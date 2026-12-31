import { formatSpan, fromDays, monthDays, toDays, yearLength } from './calendar'
import type { CalDate, Entity, TimelineAge, World, WorldCalendar } from './db'

/**
 * The sums behind the timeline's Line view (src/timelineLine.tsx): where each event sits along the
 * line, and what the ruler under it says.
 *
 * Time is counted in days, the same count the calendar uses (toDays). A world with no calendar still
 * gets a line: its years are read from what the GM wrote ("1224 to 1255 AW") and counted as 360 days.
 *
 * The line is a row of bands, one per part of the timeline (each age, "Other history", "During the
 * campaign"), in the list's own order. Inside a band time runs evenly; between bands it doesn't, so
 * thirty crowded years get as much room as a quiet thousand, and an age with no years at all
 * ("myth, tens of thousands of years") still has a place. Positions are fractions of the whole line
 * (0 at the left end, 1 at the right), and the view turns them into pixels.
 */

/** The line stops short of the box's right edge, so the last events have room for their names. */
const TAIL = 0.12

/** A year in a world with no calendar. */
const PLAIN_YEAR = 360

export const yearDays = (c: WorldCalendar | undefined) => (c ? yearLength(c) : PLAIN_YEAR)
/** The first day of a year, in days. */
export const yearStart = (c: WorldCalendar | undefined, year: number) => (c ? toDays(c, { year, month: 0, day: 1 }) : year * PLAIN_YEAR)
/** The year a day falls in. */
export const yearOf = (c: WorldCalendar | undefined, t: number) => (c ? fromDays(c, Math.floor(t)).year : Math.floor(t / PLAIN_YEAR))

const RANGE_WORD = /^\s*(?:[a-z]{1,4}\.?\s+)?(?:to|until|till|through|thru|–|—|-)\s*$/i

/**
 * The years in a written date: "690 AW" is 690, "About 31 AW" is 31, "1224 to 1255 AW" runs from one
 * to the other, "2981 AW to now" starts and doesn't end, "Before 0 AW" only ends. A number that goes
 * with a month ("14 Ashfall 3002", "the 3rd day of Needfest") is a day, not a year.
 */
export function yearsIn(text: string | undefined, c?: WorldCalendar): { from?: number; to?: number } {
  return yearsWritten(text, c).years
}

/** The years in a written date, and where its first two numbers stand in the text (to write other years in their place). */
function yearsWritten(text: string | undefined, c?: WorldCalendar): { years: { from?: number; to?: number }; at: { start: number; end: number }[] } {
  if (!text) return { years: {}, at: [] }
  const months = (c?.months ?? []).map((m) => m.name.trim().toLowerCase()).filter(Boolean)
  const found: { n: number; start: number; end: number }[] = []
  for (const m of text.matchAll(/\d[\d,]*/g)) {
    const start = m.index
    const end = start + m[0].length
    const after = text.slice(end).toLowerCase()
    // "3rd", "14th": a day. "14 Ashfall": a day too. "2e", "5th-level": not a year either.
    if (/^[a-z]/.test(after)) continue
    if (/[a-z0-9]$/i.test(text.slice(0, start))) continue
    const next = after.trimStart()
    if (months.some((name) => next.startsWith(name))) continue
    const n = Number(m[0].replace(/,/g, ''))
    if (!Number.isFinite(n)) continue
    // A minus sign counts when it isn't the dash of a range ("1224-1255").
    const before = text.slice(0, start)
    const minus = /(^|[\s(])[-−]$/.test(before) && !/\d\s*[-−]$/.test(before)
    found.push({ n: minus ? -n : n, start: minus ? start - 1 : start, end })
  }
  if (!found.length) return { years: {}, at: [] }
  const [a, b] = found
  if (b && RANGE_WORD.test(text.slice(a.end, b.start))) return a.n <= b.n ? { years: { from: a.n, to: b.n }, at: [a, b] } : { years: { from: a.n }, at: [a] }
  if (/\b(before|until|up to|ends?|ended)\b[^\d]*$/i.test(text.slice(0, a.start))) return { years: { to: a.n }, at: [a] }
  return { years: { from: a.n }, at: [a] }
}

/**
 * A written date with other years in it, its words kept: "About 31 AW" moved to 45 is "About 45 AW",
 * "1224 to 1255 AW" moved to start in 1230 is "1230 to 1261 AW". Words with no year in them
 * ("Year of Three Ships") get the year in front.
 */
export function withYears(text: string | undefined, c: WorldCalendar | undefined, from: number, to?: number) {
  const era = c?.era ? ` ${c.era}` : ''
  const was = text?.trim() ?? ''
  const { years, at } = yearsWritten(was, c)
  if (!at.length) return `${from}${to !== undefined && to > from ? ` to ${to}` : ''}${era}${was ? `, ${was}` : ''}`
  const [a, b] = at
  if (b) return `${was.slice(0, a.start)}${from}${was.slice(a.end, b.start)}${to !== undefined && to > from ? to : from + Math.max(1, (years.to ?? 0) - (years.from ?? 0))}${was.slice(b.end)}`
  const one = `${was.slice(0, a.start)}${from}${was.slice(a.end)}`
  return to !== undefined && to > from ? `${from} to ${to}${era}` : one
}

/**
 * The age an event's own date falls in, by the years written on each age ("1740 to 2981 AW",
 * "2981 AW to now", "before 1 AH"), or undefined when its date names no year or no age holds it.
 * A year where one age ends and the next begins is the next one's, unless the event was filed under
 * the one ending. An event of the campaign is
 * moved only into an age that has ended (one still running, "to now", is the campaign's time).
 * The List and the Line both file a dated event by this, so its date decides where it sits.
 */
export function ageOfDate(e: Pick<Entity, 'eventWhen' | 'eventDate' | 'eventEra'> & Partial<Pick<Entity, 'eventAge'>>, ages: TimelineAge[] | undefined, c: WorldCalendar | undefined): TimelineAge | undefined {
  if (!ages?.length) return undefined
  const written = e.eventWhen ? undefined : yearsIn(e.eventDate, c)
  const year = e.eventWhen?.year ?? written?.from ?? written?.to
  if (year === undefined) return undefined
  const spans = ages.map((a) => ({ a, ...yearsIn(a.span, c) })).filter((x) => x.from !== undefined || x.to !== undefined)
  const holds = (x: { from?: number; to?: number }, closed: boolean) => (x.from === undefined || year >= x.from) && (x.to === undefined || (closed ? year <= x.to : year < x.to))
  // On the year one age ends and the next begins, the age it was filed under, if it is one of the two.
  const own = spans.find((x) => x.a.id === e.eventAge && holds(x, true))
  const hit = own ?? spans.find((x) => holds(x, false)) ?? spans.find((x) => holds(x, true))
  if (!hit || (e.eventEra === 'campaign' && hit.to === undefined)) return undefined
  return hit.a
}

/**
 * Where a new event starts: on the world's today, in the part of the timeline today is in (the
 * campaign's in a world with a game, else the age today falls in). Nothing without a today.
 */
export function eventToday(world: Pick<World, 'calendar' | 'ages'>, building: boolean): Pick<Entity, 'eventWhen' | 'eventEra' | 'eventAge' | 'eventOrder'> | undefined {
  return world.calendar?.today ? eventOn(world, building, world.calendar.today) : undefined
}

/** Where an event on `when` sits on the timeline: its date, part, age and order, as the timeline files today. */
export function eventOn(world: Pick<World, 'calendar' | 'ages'>, building: boolean, when: CalDate): Pick<Entity, 'eventWhen' | 'eventEra' | 'eventAge' | 'eventOrder'> {
  const c = world.calendar
  const age = ageOfDate({ eventWhen: when, eventEra: building ? 'pre' : 'campaign' }, world.ages, c)
  return { eventWhen: { ...when }, eventEra: age || building ? 'pre' : 'campaign', eventAge: age?.id, eventOrder: c ? toDays(c, when) : Date.now() }
}

/**
 * History that falls in none of the ages, in the places its years belong (HISTORY-15): an age taken out,
 * or years no age was ever given, leave a gap, and what happened in it stands between the ages either
 * side of it, never after today. One part is “Other history”; where there are more, those between ages
 * say which they follow. Events with no year at all (and any that come after every age) stand last. The
 * List, the Line and the world's one web page all build their parts from this.
 */
export function historyParts(ages: TimelineAge[], history: Entity[], ageId: (e: Entity) => string | undefined, c: WorldCalendar | undefined): Era[] {
  const starts = ages.map((a) => {
    const y = yearsIn(a.span, c)
    return y.from ?? y.to
  })
  const loose = new Map<number, Entity[]>()
  for (const e of history) {
    if (ages.some((a) => a.id === ageId(e))) continue
    const written = e.eventWhen ? undefined : yearsIn(e.eventDate, c)
    const year = e.eventWhen?.year ?? written?.from ?? written?.to
    // Before the first age that begins after it; past them all, or with no year to go by, at the end.
    const next = year === undefined ? -1 : starts.findIndex((s) => s !== undefined && s > year)
    const at = next < 0 ? ages.length : next
    loose.set(at, [...(loose.get(at) ?? []), e])
  }
  const other = (at: number): Era[] => {
    const items = loose.get(at)
    if (!items) return []
    // (an age with nothing in it that the viewer can read isn't named to them: it may be the GM's own yet)
    const by = ages[at ? at - 1 : 0]
    const title = loose.size === 1 || at === ages.length || !history.some((e) => ageId(e) === by.id) ? 'Other history' : `${at ? 'After' : 'Before'} ${by.name}`
    return [{ key: at === ages.length ? 'pre' : `pre-${at}`, era: 'pre', title, items }]
  }
  return [...ages.flatMap((a, i): Era[] => [...other(i), { key: a.id, era: 'pre', age: a, title: a.name, items: history.filter((e) => ageId(e) === a.id) }]), ...other(ages.length)]
}

/** Words that give only a year ("2720 AW", "Leafrot 3011", "About 31 AW"), which a date picked on the calendar replaces. */
export const justAYear = (text: string) => /^[^\d]{0,12}-?\d[\d,]*(\s+[\p{L}.]+)?\s*$/u.test(text.trim())

/** One part of the timeline as the list has it: an age, the rest of history, or the campaign. */
export interface Era {
  key: string
  era: 'pre' | 'campaign'
  age?: TimelineAge
  title: string
  items: Entity[]
}

export interface LineEvent {
  e: Entity
  /** When it happened, in days; for an event with no date, a guess from its place in the list. */
  t?: number
  /** When it ended, for an event that lasted a while. */
  t2?: number
  /** No date of its own: placed by its order in the list. */
  guess: boolean
  /** Where it sits along the line, 0 to 1, and where it ends. */
  u: number
  u2?: number
  band: number
}

export interface Band {
  key: string
  era: 'pre' | 'campaign'
  age?: TimelineAge
  title: string
  u0: number
  u1: number
  /** The days it covers. Unset for a band with no dates in it at all: its events sit evenly, in order. */
  t0?: number
  t1?: number
  items: LineEvent[]
}

export interface Line {
  bands: Band[]
  events: LineEvent[]
  /** Today in the world, where the line reaches it. */
  today?: { u: number; t: number }
}

/** When an event starts and ends, in days, from its calendar dates or the years written on it. */
export function eventDays(e: Pick<Entity, 'eventWhen' | 'eventEnd' | 'eventDate'>, c: WorldCalendar | undefined): { t?: number; t2?: number } {
  if (c && e.eventWhen) {
    const t = toDays(c, e.eventWhen)
    const t2 = e.eventEnd ? toDays(c, e.eventEnd) : undefined
    return { t, t2: t2 !== undefined && t2 > t ? t2 : undefined }
  }
  const years = yearsIn(e.eventDate, c)
  const year = years.from ?? years.to
  if (year === undefined) return {}
  // "1224 to 1255" lasts to the end of 1255.
  return { t: yearStart(c, year), t2: years.from !== undefined && years.to !== undefined && years.to > years.from ? yearStart(c, years.to + 1) - 1 : undefined }
}

/**
 * One part of the timeline's events in the order the Line shows them: by when each happened, whether
 * that is a calendar date or a year written in words (eventDays), then by their order number. One with
 * no date at all goes where its order number fits best among the dated ones. The List, the Line and
 * the one-web-page file all sort by this, so they can't disagree.
 */
export function inTimeOrder(events: Entity[], c: WorldCalendar | undefined): Entity[] {
  const order = (e: Entity) => e.eventOrder ?? e.createdAt
  const dated: { e: Entity; t: number }[] = []
  const loose: Entity[] = []
  for (const e of events) {
    const { t } = eventDays(e, c)
    if (t === undefined) loose.push(e)
    else dated.push({ e, t })
  }
  dated.sort((a, b) => a.t - b.t || order(a.e) - order(b.e))
  if (!loose.length) return dated.map((x) => x.e)
  loose.sort((a, b) => order(a) - order(b))
  // The gap (0 is before the first dated event) with the fewest dated events on the wrong side of it by
  // their order numbers; the later one when two are as good, so it stays after the event it was put after.
  const gaps: Entity[][] = Array.from({ length: dated.length + 1 }, () => [])
  for (const e of loose) {
    const at = order(e)
    let wrong = 0
    let least = 0
    let gap = 0
    dated.forEach((x, i) => {
      wrong += order(x.e) > at ? 1 : order(x.e) < at ? -1 : 0
      if (wrong <= least) {
        least = wrong
        gap = i + 1
      }
    })
    gaps[gap].push(e)
  }
  return gaps.flatMap((g, i) => (i ? [dated[i - 1].e, ...g] : g))
}

/**
 * Lays the parts of the timeline out along one line. Each part's share of the line goes by what's in
 * it; `toScale` shares it by the time each covers instead, so a thousand quiet years are as long as
 * they were (a part with no dates, and a very short one, keep a sliver so they can still be found).
 * `reach` is days the campaign's part should run on to (its sessions, which are marked on the line
 * and may be later than its last event); they never pull it back before its first event.
 */
export function buildLine(eras: Era[], c: WorldCalendar | undefined, toScale = false, reach: number[] = []): Line {
  const year = yearDays(c)
  const today = c?.today ? toDays(c, c.today) : undefined
  const drafts = eras.map((era, i) => {
    const items = era.items.map((e) => ({ e, ...eventDays(e, c), guess: false, u: 0, band: i }) as LineEvent)
    const dated = items.filter((x) => x.t !== undefined)
    const span = era.age ? yearsIn(era.age.span, c) : {}
    const a0 = span.from !== undefined ? yearStart(c, span.from) : undefined
    const a1 = span.to !== undefined ? yearStart(c, span.to) : undefined
    const first = Math.min(a0 ?? Infinity, ...dated.map((x) => x.t!))
    const on = era.era === 'campaign' ? reach.filter((t) => Number.isFinite(t) && (!Number.isFinite(first) || t >= first - year)) : []
    // with no event dated yet, the sessions are all there is to go by
    const low = Number.isFinite(first) ? first : Math.min(Infinity, ...on)
    let high = Math.max(a1 ?? -Infinity, ...dated.map((x) => x.t2 ?? x.t!), ...on.filter((t) => t >= low))
    const last = i === eras.length - 1
    // "2981 AW to now" with nothing in it yet still runs up to today.
    if (last && Number.isFinite(low) && !Number.isFinite(high) && today !== undefined && today > low) high = today
    let t0: number | undefined
    let t1: number | undefined
    if (Number.isFinite(low) && Number.isFinite(high)) {
      // Room either side, unless the age says exactly where it starts and ends.
      const exact = dated.some((x) => !!x.e.eventWhen)
      const pad = Math.max((high - low) * 0.06, exact && high - low < year ? 3 : year / 2)
      t0 = a0 !== undefined && a0 <= low ? a0 : low - pad
      t1 = a1 !== undefined && a1 >= high ? a1 : high + pad
      // The newest part of the timeline runs up to today.
      if (last && a1 === undefined && today !== undefined && today >= t0) t1 = Math.max(t1, today + pad)
    }
    return { era, items, t0, t1, low, high }
  })
  // The room left either side of one band doesn't reach into the next: where they'd overlap, they meet.
  for (let i = 0; i + 1 < drafts.length; i++) {
    const a = drafts[i]
    const b = drafts[i + 1]
    if (a.t1 === undefined || b.t0 === undefined || a.t1 <= b.t0 || a.high > b.low) continue
    const meet = Math.min(Math.max(b.t0, a.high), b.low)
    a.t1 = meet
    b.t0 = meet
  }

  // Each band's share of the line: a little for being there, more for what's in it.
  const spans = drafts.map((d) => (d.t0 !== undefined && d.t1 !== undefined ? d.t1 - d.t0 : 0))
  const whole = spans.reduce((n, x) => n + x, 0)
  const weights = toScale && whole > 0 ? spans.map((x) => Math.max(x, whole * 0.03)) : drafts.map((d) => 1 + Math.sqrt(d.items.length))
  const total = weights.reduce((n, w) => n + w, 0) || 1
  let at = 0
  const bands: Band[] = drafts.map((d, i) => {
    const u0 = at
    at += (weights[i] / total) * (1 - TAIL)
    const u1 = i === drafts.length - 1 ? 1 - TAIL : at
    const band: Band = { key: d.era.key, era: d.era.era, age: d.era.age, title: d.era.title, u0, u1, t0: d.t0, t1: d.t1, items: d.items }
    place(band)
    return band
  })
  const events = bands.flatMap((b) => b.items)
  const now = today === undefined ? undefined : dayOn(bands, today)
  return { bands, events, today: now && today !== undefined ? { u: now.u, t: today } : undefined }
}

/** Where a day falls on the line: in the newest part that covers it, or nowhere when none does. */
export function dayOn(bands: Band[], t: number): { u: number; band: Band } | undefined {
  const home = [...bands].reverse().find((b) => b.t0 !== undefined && t >= b.t0 && t <= b.t1!)
  return home ? { u: uOf(home, t), band: home } : undefined
}

/** Where a day falls in a band that has dates. */
export const uOf = (b: Band, t: number) => b.u0 + ((t - b.t0!) / (b.t1! - b.t0! || 1)) * (b.u1 - b.u0)
/** The day at a place in a band that has dates. */
export const tOf = (b: Band, u: number) => b.t0! + ((u - b.u0) / (b.u1 - b.u0 || 1)) * (b.t1! - b.t0!)

function place(b: Band) {
  const n = b.items.length
  if (b.t0 === undefined || b.t1 === undefined) {
    b.items.forEach((x, i) => {
      x.guess = true
      x.u = b.u0 + ((i + 1) / (n + 1)) * (b.u1 - b.u0)
    })
    return
  }
  // An event with no date sits between its dated neighbours in the list.
  for (let i = 0; i < n; i++) {
    if (b.items[i].t !== undefined) continue
    let j = i
    while (j < n && b.items[j].t === undefined) j++
    const to = j < n ? b.items[j].t! : b.t1
    // After the event before it, or after that one's end when it was over by then.
    const before = i > 0 ? b.items[i - 1] : undefined
    const from = !before ? b.t0 : before.t2 !== undefined && before.t2 <= to ? before.t2 : before.t!
    for (let k = i; k < j; k++) {
      b.items[k].guess = true
      b.items[k].t = from + ((k - i + 1) / (j - i + 1)) * (Math.max(to, from) - from)
    }
    i = j
  }
  for (const x of b.items) {
    x.u = uOf(b, x.t!)
    if (x.t2 !== undefined) x.u2 = uOf(b, x.t2)
  }
}

/** The band at a spot on the line; past the last one, the last one (so a new event out there is dated beyond it). */
export const bandAt = (line: Line, u: number) => line.bands.find((b) => u >= b.u0 && u < b.u1) ?? line.bands[line.bands.length - 1]

/** How far in a band can be zoomed (as a multiple of the whole line fitting the box): down to days, or until its undated events are well apart. */
export function deepest(b: Band, width: number) {
  const share = (b.u1 - b.u0) * width || 1
  if (b.t0 === undefined || b.t1 === undefined) return Math.max(1, (240 * (b.items.length + 1)) / share)
  return Math.max(1, (64 * (b.t1 - b.t0)) / share)
}

export interface Tick {
  t: number
  label: string
  /** The label that says everything (the month and year too): used for the first mark showing in a band. */
  full: string
  /** A new year or month starting: drawn stronger. */
  major: boolean
}

const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 1000000]

/**
 * The ruler's marks for one band between two days, at a given zoom: every so many years when
 * zoomed out, then months, then days.
 */
export function ticks(b: Band, c: WorldCalendar | undefined, pxPerDay: number, from: number, to: number): Tick[] {
  if (b.t0 === undefined || b.t1 === undefined) return []
  const lo = Math.max(b.t0, from)
  const hi = Math.min(b.t1, to)
  if (!(hi >= lo)) return []
  const out: Tick[] = []
  const era = c?.era ? ` ${c.era}` : ''
  const year = yearDays(c)
  const monthPx = c ? (pxPerDay * year) / Math.max(1, c.months.length) : 0
  if (c && pxPerDay >= 20) {
    for (let t = Math.ceil(lo); t <= hi && out.length < 400; t++) {
      const d = fromDays(c, t)
      const name = c.months[d.month]?.name ?? ''
      const first = d.day === 1
      out.push({ t, label: first || pxPerDay >= 90 ? `${d.day} ${name}${first ? ` ${d.year}` : ''}` : `${d.day}`, full: `${d.day} ${name} ${d.year}${era}`, major: first })
    }
    return out
  }
  if (c && monthPx >= 60) {
    let d: CalDate = { ...fromDays(c, Math.floor(lo)), day: 1 }
    for (let n = 0; n < 400; n++) {
      const t = toDays(c, d)
      if (t > hi) break
      if (t >= lo && monthDays(c, d.month, d.year) > 0) {
        const first = d.month === 0
        out.push({ t, label: first || monthPx >= 120 ? `${c.months[d.month].name} ${d.year}` : c.months[d.month].name, full: `${c.months[d.month].name} ${d.year}${era}`, major: first })
      }
      d = d.month + 1 >= c.months.length ? { year: d.year + 1, month: 0, day: 1 } : { ...d, month: d.month + 1 }
    }
    return out
  }
  const step = STEPS.find((s) => s * year * pxPerDay >= 72) ?? STEPS[STEPS.length - 1]
  const first = Math.ceil(yearOf(c, lo) / step) * step
  for (let y = first, n = 0; n < 400; y += step, n++) {
    const t = yearStart(c, y)
    if (t > hi) break
    if (t < lo) continue
    out.push({ t, label: `${y}`, full: `${y}${era}`, major: step === 1 || y % (step * 10) === 0 })
  }
  return out
}

/** A day on the line in words, as exact as the zoom deserves: a year when zoomed out, the full date close in. */
export function dayWords(c: WorldCalendar | undefined, t: number, pxPerDay: number) {
  const era = c?.era ? ` ${c.era}` : ''
  if (!c || pxPerDay * yearDays(c) < 400) return `${yearOf(c, t)}${era}`
  const d = fromDays(c, Math.floor(t))
  const month = c.months[d.month]?.name ?? ''
  return pxPerDay < 4 ? `${month} ${d.year}${era}` : `${d.day} ${month} ${d.year}${era}`
}

/** What a new event made at a spot on the line starts with: a full date close in, just the year when zoomed out. */
export function dateForNew(b: Band, c: WorldCalendar | undefined, u: number, pxPerDay: number): Pick<Entity, 'eventWhen' | 'eventDate'> {
  if (b.t0 === undefined || b.t1 === undefined) return {}
  const t = tOf(b, u)
  if (c && pxPerDay >= 1.5) return { eventWhen: fromDays(c, Math.round(t)) }
  return { eventDate: `${yearOf(c, t)}${c?.era ? ` ${c.era}` : ''}` }
}

/** An order number that puts a new event at a spot on the line among the band's other events in the list. */
export function orderForNew(b: Band, u: number, skip?: string) {
  const order = (x: LineEvent) => x.e.eventOrder ?? x.e.createdAt
  const before = b.items.filter((x) => x.u <= u && x.e.id !== skip)
  const after = b.items.filter((x) => x.u > u && x.e.id !== skip)
  const prev = before.length ? order(before[before.length - 1]) : undefined
  const next = after.length ? order(after[0]) : undefined
  if (prev !== undefined && next !== undefined && next > prev) return (prev + next) / 2
  if (prev !== undefined) return prev + 1
  if (next !== undefined) return next - 1
  return Date.now()
}

/** An event's dates in words: its calendar dates when it has them, else what the GM wrote. */
export const whenOf = (world: World | null | undefined, e: Entity) => formatSpan(world?.calendar, e.eventWhen, e.eventEnd) || e.eventDate || ''

/** The part of an event that is being dragged: all of it, or one end of a bar. */
export type Grip = 'all' | 'start' | 'end'
/** The fields a drag on the line may change. */
export type Redated = Pick<Entity, 'eventWhen' | 'eventEnd' | 'eventDate' | 'eventOrder'>

/**
 * What dragging an event to a day on the line writes on it, or nothing when it can't be moved there
 * (a part of the timeline with no dates has no days to drag to).
 *
 * Close in, on a world with a calendar, it lands on that day. Further out it moves by whole years: an
 * event dated on the calendar keeps its month and day, and one with only a written date keeps its
 * words ("About 31 AW" becomes "About 45 AW"). Years written beside a calendar date follow it, so the
 * two never disagree. A bar moves whole, or by one end, which never crosses the other. The order
 * number puts it in the List where the Line shows it, among its part's other events (the List goes by
 * that number for an event with no date, and between two on the same day: inTimeOrder); moving only an end leaves it alone.
 */
export function redate(x: LineEvent, b: Band, c: WorldCalendar | undefined, t: number, pxPerDay: number, grip: Grip): Redated | undefined {
  if (b.t0 === undefined || b.t1 === undefined) return undefined
  const e = x.e
  const day = Math.round(Math.min(Math.max(t, b.t0), b.t1))
  const fine = !!c && pxPerDay >= 1.5
  const year = yearDays(c)
  const written = yearsIn(e.eventDate, c)
  // It never leaves its own part: a month and day that land before the part's first day (or after its last)
  // go to the same day of the year inside it, or to that first or last day when the part has no such day.
  const within = (d: CalDate): CalDate => {
    if (!c) return d
    const [lo, hi] = [Math.ceil(b.t0!), Math.floor(b.t1!)]
    let n = toDays(c, d)
    if (n < lo) n = toDays(c, { ...d, year: d.year + 1 })
    else if (n > hi) n = toDays(c, { ...d, year: d.year - 1 })
    return fromDays(c, Math.min(Math.max(n, lo), hi))
  }
  const orderAt = (t0: number) => orderForNew(b, uOf(b, Math.min(Math.max(t0, b.t0!), b.t1!)), e.id)
  if (c && e.eventWhen) {
    const start = toDays(c, e.eventWhen)
    const end = e.eventEnd && toDays(c, e.eventEnd) > start ? toDays(c, e.eventEnd) : undefined
    // By days close in; by whole years further out, the month and day kept (a day that year doesn't have, a leap day say, becomes the next real one).
    const shifted = (d: CalDate, was: number) => (fine ? fromDays(c, day) : within({ ...d, year: d.year + Math.round((day - was) / year) }))
    // Years written beside the calendar date follow it, with their words.
    const words = (from: CalDate, to: CalDate | undefined) => {
      if (written.from === undefined && written.to === undefined) return e.eventDate
      if (written.from === undefined) return withYears(e.eventDate, c, from.year)
      return withYears(e.eventDate, c, from.year, written.to !== undefined ? (to?.year ?? from.year + (written.to - written.from)) : undefined)
    }
    if (grip === 'end' && end !== undefined) {
      const to = shifted(e.eventEnd!, end)
      return toDays(c, to) > start ? { eventWhen: e.eventWhen, eventEnd: to, eventDate: words(e.eventWhen, to), eventOrder: e.eventOrder } : undefined
    }
    const from = shifted(e.eventWhen, start)
    const t0 = toDays(c, from)
    if (grip === 'start' && end !== undefined) return t0 < end ? { eventWhen: from, eventEnd: e.eventEnd, eventDate: words(from, e.eventEnd), eventOrder: orderAt(t0) } : undefined
    const to = end !== undefined ? fromDays(c, end + (t0 - start)) : undefined
    return { eventWhen: from, eventEnd: to, eventDate: words(from, to), eventOrder: orderAt(t0) }
  }
  if (fine && c && grip === 'all' && written.to === undefined) {
    // a day of its own now; a year written on it follows, with its words
    const eventWhen = fromDays(c, day)
    return { eventWhen, eventEnd: undefined, eventDate: written.from !== undefined ? withYears(e.eventDate, c, eventWhen.year) : e.eventDate, eventOrder: orderAt(day) }
  }
  // Only years to go by: the nearest year to where it was dropped (a bar's end is the last day of its last year).
  const y = yearOf(c, day + year / 2)
  if (written.from !== undefined && written.to !== undefined) {
    if (grip === 'start') return y < written.to ? { eventDate: withYears(e.eventDate, c, y, written.to), eventOrder: orderAt(yearStart(c, y)) } : undefined
    if (grip === 'end') {
      const last = yearOf(c, day + 1 + year / 2) - 1
      return last > written.from ? { eventDate: withYears(e.eventDate, c, written.from, last), eventOrder: e.eventOrder } : undefined
    }
    return { eventDate: withYears(e.eventDate, c, y, y + (written.to - written.from)), eventOrder: orderAt(yearStart(c, y)) }
  }
  return { eventDate: withYears(e.eventDate, c, y), eventOrder: orderAt(yearStart(c, y)) }
}
