import { newId, type Availability, type DateOption, type HandAnswer } from '../db'

/**
 * The sums behind the session date planner (`src/players/Schedule.tsx`): a stretch of days made in
 * one go, who is in the planner, and which dates the group can play.
 *
 * Who answers and where it is kept:
 * - a player in the app answers through `set_availability` (the `availability` table, one row per
 *   date and player), and reads everyone's answers in `member_world`;
 * - the GM's own answer and the answers of people who aren't in the app, typed in by the GM by name,
 *   ride on the date itself (`DateOption.hand`), inside the campaign's `schedule`. Players in the
 *   group read them with the campaign; `player_view` leaves the schedule out for a public link, and
 *   `publicCopy.ts` never copies it. No server change.
 */

/** A row of the planner: the GM, a player in the app (by user id), or someone typed in by name. */
export interface Planner {
  /** `gm`, `u:<user id>` or `n:<name>`. */
  key: string
  name: string
  kind: 'gm' | 'player' | 'hand'
  /** The person reading: "you’re a maybe", never "You is". */
  you?: boolean
  /** How a sentence calls them, when that isn't their name ("your GM"). */
  said?: string
}

export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** The local calendar day of a date option ("2027-01-08"). */
export const dayOf = (o: DateOption) => o.at.slice(0, 10)

/** A date with no hour (a day set on the Desk, src/playDate.ts): the same day for everyone, wherever they are. */
export const isDayOnly = (o: DateOption) => !o.at.includes('T')

/** The moment a date begins, on the reader's clock: its hour, or the start of its day. NaN when it can't be read. */
export const startOf = (o: DateOption) => new Date(isDayOnly(o) ? `${o.at}T00:00` : (o.utc ?? o.at)).getTime()

/** Whether a booked date is still to come: until half a day after its hour, or for all of its day when it has none. */
export const isComing = (o: DateOption, now = Date.now()) => (isDayOnly(o) ? o.at >= localDay(new Date(now)) : startOf(o) > now - 12 * 3_600_000)

/** "2027-01-08" for a Date, in the device's own time. */
export function localDay(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** The day of the week of a "2027-01-08" day, 0 for Sunday. */
export const weekdayOf = (day: string) => new Date(`${day}T12:00`).getDay()

/**
 * The day a date falls on for whoever is reading it (CODE-2): the moment itself in this device's
 * own time, as the planner shows it (a Friday evening in New York is Saturday morning in Sydney),
 * or the plain day when no moment was kept. The GM's own day is the same as before.
 */
export function readerDay(o: DateOption) {
  const t = o.utc ? new Date(o.utc) : undefined
  return t && !isNaN(t.getTime()) ? localDay(t) : dayOf(o)
}

/** Whether a date is still ahead (or today) for the reader, so it's worth asking about. */
export function stillAhead(o: DateOption, now = Date.now()) {
  return readerDay(o) >= localDay(new Date(now))
}

/**
 * The days of a stretch: from `from` (a "2027-01-08" day) for `weeks` weeks, on the days of the
 * week ticked (0 is Sunday), each at `time` ("19:00"). Days already on offer are left out, and the
 * stretch never makes more than 60 dates.
 */
export function stretch({ from, weeks, days, time, have = [] }: { from: string; weeks: number; days: number[]; time: string; have?: DateOption[] }): DateOption[] {
  const taken = new Set(have.map(dayOf))
  const start = new Date(`${from}T12:00`)
  if (isNaN(start.getTime()) || !days.length) return []
  const out: DateOption[] = []
  for (let i = 0; i < Math.min(weeks, 12) * 7 && out.length < 60; i++) {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    const day = localDay(d)
    if (!days.includes(d.getDay()) || taken.has(day)) continue
    const at = `${day}T${time || '19:00'}`
    const utc = new Date(at)
    out.push({ id: newId(), at, ...(isNaN(utc.getTime()) ? {} : { utc: utc.toISOString() }) })
  }
  return out
}

/** The people typed in by name, in the order they were first added (every date is looked at). */
export function handNames(options: DateOption[]) {
  const names: string[] = []
  for (const o of options) for (const h of o.hand ?? []) if (!h.gm && h.name && !names.includes(h.name)) names.push(h.name)
  return names
}

/** The hand-kept answer of the GM (`gm`) or of someone typed in by name, on one date. */
export function handAnswer(o: DateOption, who: { gm: true } | { name: string }) {
  const h = (o.hand ?? []).find((x) => ('gm' in who ? x.gm : !x.gm && x.name === who.name))
  return h?.answer
}

/** The date with a hand-kept answer set (or taken back with undefined); the person stays in the planner. */
export function withHand(o: DateOption, who: { gm: true } | { name: string }, answer: Availability | undefined): DateOption {
  const rest = (o.hand ?? []).filter((x) => !('gm' in who ? x.gm : !x.gm && x.name === who.name))
  const entry: HandAnswer = 'gm' in who ? { name: '', gm: true, ...(answer ? { answer } : {}) } : { name: who.name, ...(answer ? { answer } : {}) }
  // The GM's own row is always there, so an empty GM entry isn't kept.
  const keep = answer || !('gm' in who)
  const hand = keep ? [...rest, entry] : rest
  const { hand: _h, ...bare } = o
  return hand.length ? { ...bare, hand } : bare
}

/** Taps go round: blank, can, maybe, can't, blank. */
export function nextAnswer(a: Availability | undefined): Availability | undefined {
  return a === undefined ? 'yes' : a === 'yes' ? 'maybe' : a === 'maybe' ? 'no' : undefined
}

export interface DateVerdict {
  option: DateOption
  yes: Planner[]
  maybe: Planner[]
  no: Planner[]
  /** Hasn't answered this date. */
  waiting: Planner[]
  /** Everyone can make it (every answer yes). */
  everyone: boolean
}

/** Who can make each date still ahead, best first: fewest can't, then fewest not answered, then fewest maybes, then soonest. */
export function bestDates(options: DateOption[], people: Planner[], answerOf: (o: DateOption, p: Planner) => Availability | undefined, now = Date.now()): DateVerdict[] {
  return options
    .filter((o) => stillAhead(o, now))
    .map((option) => {
      const v: DateVerdict = { option, yes: [], maybe: [], no: [], waiting: [], everyone: false }
      for (const p of people) {
        const a = answerOf(option, p)
        ;(a === 'yes' ? v.yes : a === 'maybe' ? v.maybe : a === 'no' ? v.no : v.waiting).push(p)
      }
      v.everyone = people.length > 0 && v.yes.length === people.length
      return v
    })
    .sort(
      (a, b) =>
        a.no.length - b.no.length ||
        a.waiting.length - b.waiting.length ||
        a.maybe.length - b.maybe.length ||
        (a.option.utc ?? a.option.at).localeCompare(b.option.utc ?? b.option.at),
    )
}

/** "Ash and Sam", "you, your GM and Sam". */
export function names(list: Planner[]) {
  const n = list.map((p) => (p.you ? 'you' : (p.said ?? p.name)))
  return n.length < 2 ? (n[0] ?? '') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`
}

/** One line on a date: who can't, who might, who hasn't said. */
export const verdictLine = (v: DateVerdict) => `${verdictWords(v).replace(/^./, (c) => c.toUpperCase())}.`

/** The same inside a sentence, with no capital of its own: a person's name keeps the one it has. */
export function verdictWords(v: DateVerdict) {
  if (v.everyone) return 'everyone can make it'
  const parts: string[] = []
  if (v.no.length) parts.push(`${names(v.no)} can’t`)
  if (v.maybe.length) parts.push(`${names(v.maybe)} ${v.maybe.length > 1 ? 'are maybes' : v.maybe[0].you ? '’re a maybe' : 'is a maybe'}`.replace(' ’', '’'))
  if (v.waiting.length) parts.push(`waiting on ${names(v.waiting)}`)
  if (!v.no.length && !v.waiting.length && v.maybe.length) parts.unshift('no one says no')
  return parts.join(', ')
}

const USUAL_KEY = 'atlas.usualDays'

/** The days of the week this device's person is usually free (0 is Sunday): kept on the device only. */
export function usualDays(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(USUAL_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((n) => Number.isInteger(n) && n >= 0 && n < 7) : []
  } catch {
    return []
  }
}

export function setUsualDays(days: number[]) {
  try {
    localStorage.setItem(USUAL_KEY, JSON.stringify([...new Set(days)].sort()))
  } catch {
    /* a private window: it just isn't kept */
  }
}

/** The answers the usual days give the dates not answered yet: yes on a usual day, no on any other. */
export function fillFromUsual(options: DateOption[], usual: number[], mine: (o: DateOption) => Availability | undefined, now = Date.now()) {
  return options
    .filter((o) => stillAhead(o, now) && !mine(o))
    .map((o) => ({ option: o, answer: (usual.includes(weekdayOf(readerDay(o))) ? 'yes' : 'no') as Availability }))
}
