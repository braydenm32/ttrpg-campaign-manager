import { formatDate, fromDays, monthDays, toDays } from './calendar'
import type { CalDate, Entity, MapAge, Pin, PinStage, PinWhen, WorldCalendar } from './db'
import { eventDays, yearDays, yearOf, yearStart } from './timelineScale'

/**
 * Maps through time: the sums. Anything on a map (a pin, a region, a road, a realm) can say when it
 * appears and when it is gone, and where it stands or how it is shaped from later dates on. The time
 * bar under the map (src/mapTimeBar.tsx) picks a date, and the map draws what was there then.
 *
 * Time is counted in days, the count the calendar and the timeline's Line view use (toDays). A world
 * with no calendar counts years of 360 days, as the timeline does. Nothing here draws.
 *
 * All of it is kept on the pin (Pin.since, Pin.until, Pin.stages), so every pin rule holds: players
 * get a thing's dates only with the thing, and nothing of one they can't see.
 */

type Cal = WorldCalendar | undefined

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
/** A date as it should be kept, from one that was synced or imported (which could hold anything). */
export const cleanWhen = (w: unknown): PinWhen | undefined => {
  const x = w as PinWhen | undefined
  // (a number too big to be a year, a month or a day is not one: the server reads it the same way, pin_when)
  if (!x || typeof x !== 'object' || !isNum(x.year) || !(Math.abs(x.year) < 1e15)) return undefined
  const month = isNum(x.month) && x.month >= 0 && x.month < 1e6 ? Math.floor(x.month) : undefined
  const day = month !== undefined && isNum(x.day) && x.day >= 1 && x.day < 1e6 ? Math.floor(x.day) : undefined
  return { year: Math.round(x.year), ...(month !== undefined ? { month } : {}), ...(day !== undefined ? { day } : {}) }
}

/** The first day a date covers. A month the calendar no longer has counts as the whole year. */
export function startOf(c: Cal, w: PinWhen): number {
  if (!c || w.month === undefined || !c.months[w.month]) return yearStart(c, w.year)
  const days = Math.max(1, monthDays(c, w.month, w.year))
  return toDays(c, { year: w.year, month: w.month, day: w.day === undefined ? 1 : Math.min(Math.max(1, w.day), days) })
}

/** The last day a date covers: "until 2994" lasts to the end of 2994. */
export function endOf(c: Cal, w: PinWhen): number {
  if (!c || w.month === undefined || !c.months[w.month]) return yearStart(c, w.year + 1) - 1
  if (w.day === undefined) return toDays(c, { year: w.year, month: w.month, day: 1 }) + Math.max(1, monthDays(c, w.month, w.year)) - 1
  return startOf(c, w)
}

/** A date in words: "2994 AW", "Ashfall 2994 AW", "14 Ashfall 2994 AW". */
export function whenText(c: Cal, w: PinWhen | undefined): string {
  if (!w) return ''
  const era = c?.era ? ` ${c.era}` : ''
  const m = c && w.month !== undefined ? c.months[w.month] : undefined
  if (!c || !m) return `${w.year}${era}`
  if (w.day === undefined) return `${m.name} ${w.year}${era}`
  return formatDate(c, { year: w.year, month: w.month!, day: w.day }, false) || `${w.year}${era}`
}

/** A day as a date: a whole year when it is the first day of one, else the day itself. */
export function whenOfDay(c: Cal, t: number): PinWhen {
  if (!c) return { year: yearOf(c, t) }
  const d = fromDays(c, Math.floor(t))
  return d.month === 0 && d.day === 1 ? { year: d.year } : d
}

export const dayText = (c: Cal, t: number) => whenText(c, whenOfDay(c, t))

/** Today in the world, in days; with no calendar (or no date set in it), after everything. */
export const nowDay = (c: Cal) => (c?.today ? toDays(c, c.today) : Infinity)

/** Whether anything about it is dated. */
export const hasTime = (p: Pick<Pin, 'since' | 'until' | 'stages'>) => !!(cleanWhen(p.since) || cleanWhen(p.until) || stagesOf(p, undefined).length)

/** Its stages that can be read, oldest first, each with its place in `pin.stages` and its first day. */
export function stagesOf(p: Pick<Pin, 'stages'>, c: Cal): { stage: PinStage; i: number; t: number }[] {
  if (!Array.isArray(p.stages)) return []
  return p.stages
    .flatMap((stage, i) => {
      const at = cleanWhen(stage?.at)
      return at ? [{ stage, i, t: startOf(c, at) }] : []
    })
    .sort((a, b) => a.t - b.t || a.i - b.i)
}

/** Whether it is on the map on a day. */
export function existsAt(p: Pick<Pin, 'since' | 'until'>, c: Cal, t: number) {
  const since = cleanWhen(p.since)
  const until = cleanWhen(p.until)
  return (!since || t >= startOf(c, since)) && (!until || t <= endOf(c, until))
}

/** Which of its stages is showing on a day: its place in `pin.stages`, or -1 for how it starts. */
export function stageAt(p: Pick<Pin, 'stages'>, c: Cal, t: number) {
  let found = -1
  for (const s of stagesOf(p, c)) if (s.t <= t) found = s.i
  return found
}

const spot = (x: unknown): x is [number, number] => Array.isArray(x) && x.length === 2 && isNum(x[0]) && isNum(x[1])

/** The pin as it stands on a day, whether or not it is on the map then (the same object when nothing moved). */
export function shapeAt<P extends Pin>(p: P, c: Cal, t: number): P {
  const i = stageAt(p, c, t)
  if (i < 0) return p
  const s = p.stages![i]
  const position = spot(s.position) ? s.position : p.position
  const points = Array.isArray(s.points) && s.points.length && s.points.every(spot) ? s.points : p.points
  return position === p.position && points === p.points ? p : { ...p, position, points }
}

/** The pin as the map draws it on a day, or nothing when it isn't there then. */
export const pinAt = <P extends Pin>(p: P, c: Cal, t: number): P | undefined => (existsAt(p, c, t) ? shapeAt(p, c, t) : undefined)

/** What to save when it is moved or reshaped while the map shows a day: the stage showing then changes, the others stay. */
export function movePatch(p: Pick<Pin, 'stages'>, c: Cal, t: number, shape: { position?: [number, number]; points?: [number, number][] }): Partial<Pin> {
  const i = stageAt(p, c, t)
  if (i < 0) return shape
  return { stages: p.stages!.map((s, n) => (n === i ? { ...s, ...shape } : s)) }
}

/**
 * A new stage from a date on, starting as a copy of how the pin stands just then (so nothing jumps
 * until it is moved). A date that already has a stage keeps it.
 */
export function withStage(p: Pin, c: Cal, at: PinWhen): PinStage[] {
  const t = startOf(c, at)
  const all = stagesOf(p, c)
  if (all.some((s) => s.t === t)) return p.stages ?? []
  const now = shapeAt(p, c, t)
  const stage: PinStage = { at, ...(now.position ? { position: [now.position[0], now.position[1]] } : {}), ...(now.points ? { points: now.points.map(([y, x]) => [y, x] as [number, number]) } : {}) }
  return [...all.filter((s) => s.t < t).map((s) => s.stage), stage, ...all.filter((s) => s.t > t).map((s) => s.stage)]
}

/**
 * What players get of a pin's dates is worked out the way the server works it out (player_pin in
 * supabase/migrations/20261211000000_pin_dates.sql), part by part, not by counting days: dates are
 * compared as (year, month, day) as they are written. For any date the app itself writes the two
 * agree with the day count; for an odd one (a day its month doesn't have, a today past the end of
 * its month) the device must never show a player more than the server would send, so it reads them
 * the server's way. tests/pin-dates.spec.ts and supabase/tests/pin_dates.sql hold the same cases.
 */
type Key = [number, number, number]
/** Today for that sum: three numbers; 'none' when the world has no today (nothing is later); nothing when it is there but can't be read (everything dated stays back). */
function todayKey(c: Cal): Key | 'none' | undefined {
  const t = (c && typeof c === 'object' ? (c as { today?: unknown }).today : undefined) as { year?: unknown; month?: unknown; day?: unknown } | null | undefined
  if (t === undefined || t === null) return 'none'
  return typeof t === 'object' && isNum(t.year) && isNum(t.month) && isNum(t.day) ? [t.year, t.month, t.day] : undefined
}
const monthsIn = (c: Cal) => (c && Array.isArray(c.months) ? c.months.length : 0)
/** The first day a date covers, as (year, month, day); a month the calendar doesn't have counts as the year. */
const keyOf = (w: PinWhen, months: number): Key => (w.month !== undefined && w.month < months ? [w.year, w.month, w.day ?? 1] : [w.year, 0, 1])
const before = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]
  return false
}
/** Whether a date's first day has come. */
function hasCome(w: PinWhen, c: Cal) {
  const today = todayKey(c)
  if (today === 'none') return true
  return !!today && !before(today, keyOf(w, monthsIn(c)))
}
/** Whether a date is wholly behind today: a year alone lasts to the end of the year, a month alone to the end of the month. */
function isOver(w: PinWhen, c: Cal) {
  const today = todayKey(c)
  if (today === 'none') return true
  if (!today) return false
  const months = monthsIn(c)
  if (!(w.month !== undefined && w.month < months)) return w.year < today[0]
  if (w.day === undefined) return before([w.year, w.month], [today[0], today[1]])
  return before(keyOf(w, months), today)
}
/** A Private mark as the server reads it: anything but nothing or a plain no. */
const marked = (m: unknown) => m !== undefined && m !== null && m !== false

/**
 * A pin as players get it, or nothing when it isn't on the map for them yet. The server does the same
 * sum (player_pin) before a pin leaves it; this is for everything this device draws for players
 * itself: the view as a player, the live map, print, the exported picture, the one web page. On a
 * player's own device the pin has already been through it, and comes back as it is.
 *
 * Players never get anything dated after today in the world: a pin that appears later isn't sent, the
 * day one will be gone is left off (to them it is still there), and so is a later spot or shape. Nor
 * anything the GM marked Private (`sinceGm`, `untilGm`, a stage's `gm`), whenever it is. A world with
 * no today has no "later"; a today that can't be read keeps every dated thing back.
 */
export function playersPin<P extends Pin>(p: P, c: Cal): P | undefined {
  // Nothing dated and nothing marked: the pin itself, so whoever asks can tell nothing was held back.
  if (p.since === undefined && p.until === undefined && p.stages === undefined && p.sinceGm === undefined && p.untilGm === undefined) return p
  const since = cleanWhen(p.since)
  const until = cleanWhen(p.until)
  if (since && !hasCome(since, c)) return undefined
  const stages: PinStage[] = []
  for (const stage of Array.isArray(p.stages) ? p.stages : []) {
    const at = stage && typeof stage === 'object' ? cleanWhen(stage.at) : undefined
    if (!at || marked(stage.gm) || !hasCome(at, c)) continue
    // Only its date and its place: nothing else kept on a stage goes along.
    stages.push({ at, ...(Array.isArray(stage.position) ? { position: stage.position } : {}), ...(Array.isArray(stage.points) ? { points: stage.points } : {}) })
  }
  const { since: _since, until: _until, stages: _stages, sinceGm: _sinceGm, untilGm: _untilGm, ...rest } = p
  return {
    ...rest,
    ...(since && !marked(p.sinceGm) ? { since } : {}),
    ...(until && !marked(p.untilGm) && isOver(until, c) ? { until } : {}),
    ...(stages.length ? { stages } : {}),
  } as P
}

/** Whether players get less of a pin's dates than the GM keeps: something Private, or something still to come. */
export function keptBack(p: Pin, c: Cal): { later: boolean; marked: boolean } {
  const since = cleanWhen(p.since)
  const until = cleanWhen(p.until)
  const stages = (Array.isArray(p.stages) ? p.stages : []).flatMap((s) => {
    const at = s && typeof s === 'object' ? cleanWhen(s.at) : undefined
    return at ? [{ at, gm: marked(s.gm) }] : []
  })
  return {
    marked: !!((since && marked(p.sinceGm)) || (until && marked(p.untilGm)) || stages.some((s) => s.gm)),
    later: !!((since && !hasCome(since, c)) || (until && !marked(p.untilGm) && !isOver(until, c)) || stages.some((s) => !s.gm && !hasCome(s.at, c))),
  }
}

/** The days on which something on the map changes: it appears, is gone (the day after its last), moves or changes shape. */
export function changeDays(pins: Pin[], c: Cal): number[] {
  const days = new Set<number>()
  for (const p of pins) {
    const since = cleanWhen(p.since)
    const until = cleanWhen(p.until)
    if (since) days.add(startOf(c, since))
    if (until) days.add(endOf(c, until) + 1)
    for (const s of stagesOf(p, c)) days.add(s.t)
  }
  return [...days].sort((a, b) => a - b)
}

export interface MapChange {
  t: number
  /** "The Regency appears; Fort Mercy is gone" */
  text: string
}

/** What changes on each of those days, in words, for the "Jump to" list. Pass only the pins the reader can see. */
export function changeList(pins: Pin[], c: Cal, nameOf: (p: Pin) => string): MapChange[] {
  const on = new Map<number, string[]>()
  const say = (t: number, words: string) => on.set(t, [...(on.get(t) ?? []), words])
  for (const p of pins) {
    const name = nameOf(p)
    const since = cleanWhen(p.since)
    const until = cleanWhen(p.until)
    if (since) say(startOf(c, since), `${name} appears`)
    for (const s of stagesOf(p, c)) say(s.t, `${name} ${p.kind === 'point' ? 'moves' : 'changes shape'}`)
    if (until) say(endOf(c, until) + 1, `${name} is gone`)
  }
  return [...on.entries()].sort((a, b) => a[0] - b[0]).map(([t, list]) => ({ t, text: list.length > 3 ? `${list.slice(0, 3).join('; ')} and ${list.length - 3} more` : list.join('; ') }))
}

/** The stretch of time the bar covers: every dated thing on the map, today, and the date it is on, with room either side. */
export function timeRange(pins: Pin[], c: Cal, also: number[] = [], upTo?: number, changes: number[] = []): { lo: number; hi: number } | undefined {
  // (`changes`: other days the map changes on, such as the day its picture does)
  const days = [...changeDays(pins, c), ...changes.filter(Number.isFinite)]
  if (!days.length) return undefined
  const today = nowDay(c)
  const all = [...days, ...also, ...(Number.isFinite(today) ? [today] : [])].filter(Number.isFinite)
  let lo = Math.min(...all)
  let hi = Math.max(...all)
  const year = yearDays(c)
  const pad = Math.max((hi - lo) * 0.08, hi - lo < year ? 30 : year)
  lo = Math.floor(lo - pad)
  hi = Math.ceil(hi + pad)
  // (for a reader who isn't the owner: no further than today, so the bar doesn't invite a look ahead)
  if (upTo !== undefined && Number.isFinite(upTo) && upTo > lo) hi = Math.min(hi, Math.max(upTo, ...also.filter(Number.isFinite)))
  return { lo, hi }
}

/**
 * Where a drag of the bar lands: on whole years when the bar covers many of them (days otherwise),
 * and on a day something changes when it is close by, so "the day the border moved" is easy to hit.
 */
export function snapDay(c: Cal, t: number, range: { lo: number; hi: number }, changes: number[]) {
  const span = range.hi - range.lo
  const near = changes.reduce<number | undefined>((best, d) => (Math.abs(d - t) <= span * 0.012 && (best === undefined || Math.abs(d - t) < Math.abs(best - t)) ? d : best), undefined)
  if (near !== undefined) return near
  if (span <= yearDays(c) * 3) return Math.round(t)
  const y = yearOf(c, t)
  const [a, b] = [yearStart(c, y), yearStart(c, y + 1)]
  return t - a < b - t ? a : b
}

/** The date in the address: "2994", "2994.9" (a month, counted from 1) or "2994.9.14". */
export const atParam = (w: PinWhen) => [w.year, ...(w.month !== undefined ? [w.month + 1, ...(w.day !== undefined ? [w.day] : [])] : [])].join('.')

export function readAt(text: string | null | undefined): PinWhen | undefined {
  const m = /^(-?\d{1,7})(?:\.(\d{1,3})(?:\.(\d{1,3}))?)?$/.exec(text ?? '')
  if (!m) return undefined
  return cleanWhen({ year: Number(m[1]), month: m[2] ? Number(m[2]) - 1 : undefined, day: m[3] ? Number(m[3]) : undefined })
}

/** When it is on the map, in words: "Since 1742 AW", "Until 2994 AW", "1742 AW to 2994 AW". Empty when it always is. */
export function spanText(c: Cal, p: Pick<Pin, 'since' | 'until'>) {
  const since = whenText(c, cleanWhen(p.since))
  const until = whenText(c, cleanWhen(p.until))
  return since && until ? `${since} to ${until}` : since ? `Since ${since}` : until ? `Until ${until}` : ''
}

/** A timeline event as the bar marks it. */
export interface BarEvent {
  e: Entity
  t: number
  t2?: number
}

/** The timeline's events that fall inside the bar's stretch of time, oldest first. Pass only pages the reader can see. */
export function eventsOnBar(entities: Entity[], c: Cal, range: { lo: number; hi: number } | undefined): BarEvent[] {
  if (!range) return []
  const out: BarEvent[] = []
  for (const e of entities) {
    if (e.type !== 'event' || e.template) continue
    const { t, t2 } = eventDays(e, c)
    if (t === undefined || (t2 ?? t) < range.lo || t > range.hi) continue
    out.push({ e, t, t2 })
  }
  return out.sort((a, b) => a.t - b.t)
}

/** What the timeline says about a day: the event of that very day or going on then (the shortest, if several), else the last one before it. */
export function eventAt(events: BarEvent[], t: number): { how: 'day' | 'during' | 'after'; event: BarEvent } | undefined {
  const day = Math.floor(t)
  const on = events.filter((x) => x.t <= day && (x.t2 ?? x.t) >= day).sort((a, b) => (a.t2 ?? a.t) - a.t - ((b.t2 ?? b.t) - b.t))[0]
  if (on) return { how: on.t2 === undefined ? 'day' : 'during', event: on }
  const last = events.filter((x) => (x.t2 ?? x.t) < day).sort((a, b) => (a.t2 ?? a.t) - (b.t2 ?? b.t)).pop()
  return last ? { how: 'after', event: last } : undefined
}

/** A pin's date when the calendar's list of months changes (src/calendarDates.ts): one that is only a year stays, one inside a month that is gone keeps its year. */
export function moveWhen(w: PinWhen | undefined, move: (d: CalDate) => CalDate | undefined): PinWhen | undefined {
  const x = cleanWhen(w)
  if (!x || x.month === undefined) return x
  const d = move({ year: x.year, month: x.month, day: x.day ?? 1 })
  return !d ? { year: x.year } : x.day === undefined ? { year: d.year, month: d.month } : d
}

/**
 * A date as it is written by hand ("2981", "Frostcall 2981", "14 Frostcall 2981"), read with the
 * calendar's month names. Nothing when it isn't one. (The example world's maps write their dates so.)
 */
export function readWhen(text: string | undefined, c: Cal): PinWhen | undefined {
  const m = /^(?:(?:(\d{1,3})\s+)?(\S.*?)\s+)?(-?\d{1,7})$/.exec((text ?? '').trim())
  if (!m) return undefined
  const year = Number(m[3])
  if (m[2] === undefined) return { year }
  const month = (c?.months ?? []).findIndex((x) => x.name.trim().toLowerCase() === m[2].toLowerCase())
  if (month < 0) return undefined
  return m[1] === undefined ? { year, month } : { year, month, day: Number(m[1]) }
}

/** The first day after a date is over: 1 Frostcall after “Leafrot 2981”, the new year after “2981”. */
export const dayAfter = (c: Cal, w: PinWhen): PinWhen => (c ? whenOfDay(c, endOf(c, w) + 1) : { year: w.year + 1 })

/** A map's earlier pictures as they should be kept (a synced or imported list could hold anything), oldest first. */
export function agesOf(list: unknown, c: Cal): { age: MapAge; last: number }[] {
  if (!Array.isArray(list)) return []
  const out: { age: MapAge; last: number }[] = []
  for (const a of list as MapAge[]) {
    const until = cleanWhen(a?.until)
    if (!until || typeof a.imageId !== 'string' || !a.imageId || typeof a.id !== 'string') continue
    out.push({ age: { id: a.id, until, imageId: a.imageId, ...(typeof a.from === 'string' && a.from ? { from: a.from } : {}) }, last: endOf(c, until) })
  }
  return out.sort((a, b) => a.last - b.last)
}

/**
 * The earlier picture a map had on a day: the first one that lasts that long. None: the map's own
 * picture, which is today's, so from today on (when the world has a today) it is always that one.
 */
export function ageAt(list: unknown, c: Cal, t: number): MapAge | undefined {
  if (!Number.isFinite(t)) return undefined
  const today = nowDay(c)
  if (Number.isFinite(today) && t >= today) return undefined
  return agesOf(list, c).find((a) => t <= a.last)?.age
}

/** The "Jump to" list with the days the picture changes put in. */
export function withAges(changes: MapChange[], list: unknown, c: Cal): MapChange[] {
  const on = new Map(changes.map((x) => [x.t, x.text]))
  for (const a of agesOf(list, c)) on.set(a.last + 1, [on.get(a.last + 1), 'The map’s picture changes'].filter(Boolean).join('; '))
  return [...on.entries()].sort((a, b) => a[0] - b[0]).map(([t, text]) => ({ t, text }))
}
