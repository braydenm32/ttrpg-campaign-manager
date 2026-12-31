import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Help } from './help'
import { buildingWorlds, db, type CalDate, type Entity, type Session, type World, type WorldCalendar } from './db'
import { Ico } from './icons'
import { ArrowDown, ArrowUp, CalendarBlank, CloudSun, Confetti, DiceFive, Moon } from '@phosphor-icons/react'
import { pagePath, worldPath } from './paths'
import { DraftText, VisibilityBadge } from './components'
import { useWordsHere } from './building'
import { toast } from './undo'
import { onePress } from './onePress'
import { useReview } from './review'
import { CLIMATES, FEELS, seasonIcon, seasonOn, usualSeasons } from './weather'
import { aheadInWorld, dayKey, inDaysText, moveWorldDate, setTodaysWeather, weatherFollows } from './worldDate'
import { useVisibleEntities } from './hooks'
import { changeCalendar, moveMonth, putCalendarBack, toCalendar } from './calendarDates'
import { DayList } from './monthDay'

/**
 * In-world calendars: month and day names, the era after the year, and moons. Dates are stored as
 * { year, month, day } and turned into a day count for sorting, weekdays and moon phases.
 * Leap years add days to chosen months (or bring in a leap-year-only festival) every so many years.
 */

const months = (list: [string, number][]) => list.map(([name, days]) => ({ name, days }))

/**
 * The ready-made calendars. Five belong to published worlds: each goes by its calendar's own name, never
 * its world's (the owner's launch answer 7b, WORDS-4). The keys are kept in worlds (`preset`) and must
 * never change.
 */
export const CALENDAR_PRESETS: Record<string, { label: string; calendar: WorldCalendar }> = {
  harptos: {
    label: 'Harptos',
    calendar: {
      preset: 'harptos',
      months: months([
        ['Hammer', 30], ['Midwinter', 1], ['Alturiak', 30], ['Ches', 30], ['Tarsakh', 30], ['Greengrass', 1], ['Mirtul', 30], ['Kythorn', 30],
        ['Flamerule', 30], ['Midsummer', 1], ['Shieldmeet', 0], ['Eleasis', 30], ['Eleint', 30], ['Highharvestide', 1], ['Marpenoth', 30], ['Uktar', 30],
        ['Feast of the Moon', 1], ['Nightal', 30],
      ]).map((m) => (m.days <= 1 ? { ...m, festival: true, leapDays: m.name === 'Shieldmeet' ? 1 : undefined } : m)),
      // Shieldmeet, the day after Midsummer, comes every fourth year.
      leapEvery: 4,
      // The Realms count days in tendays, without names.
      weekdays: [],
      era: 'DR',
      moons: [{ name: 'Selûne', cycle: 30.4375, offset: 0 }],
      today: { year: 1492, month: 0, day: 1 },
    },
  },
  golarion: {
    label: 'Absalom Reckoning',
    calendar: {
      preset: 'golarion',
      months: months([
        ['Abadius', 31], ['Calistril', 28], ['Pharast', 31], ['Gozran', 30], ['Desnus', 31], ['Sarenith', 30], ['Erastus', 31], ['Arodus', 31],
        ['Rova', 30], ['Lamashan', 31], ['Neth', 30], ['Kuthona', 31],
      ]).map((m) => (m.name === 'Calistril' ? { ...m, leapDays: 1 } : m)),
      // Calistril gets a 29th day every eighth year.
      leapEvery: 8,
      weekdays: ['Moonday', 'Toilday', 'Wealday', 'Oathday', 'Fireday', 'Starday', 'Sunday'],
      era: 'AR',
      moons: [{ name: 'Somal', cycle: 29.5, offset: 0 }],
      today: { year: 4725, month: 0, day: 1 },
    },
  },
  eberron: {
    label: 'Galifar',
    calendar: {
      preset: 'eberron',
      months: months([
        ['Zarantyr', 28], ['Olarune', 28], ['Therendor', 28], ['Eyre', 28], ['Dravago', 28], ['Nymm', 28], ['Lharvion', 28], ['Barrakas', 28],
        ['Rhaan', 28], ['Sypheros', 28], ['Aryth', 28], ['Vult', 28],
      ]),
      weekdays: ['Sul', 'Mol', 'Zol', 'Wir', 'Zor', 'Far', 'Sar'],
      era: 'YK',
      moons: [],
      today: { year: 998, month: 0, day: 1 },
    },
  },
  greyhawk: {
    label: 'Common Year',
    calendar: {
      preset: 'greyhawk',
      months: months([
        ['Needfest', 7], ['Fireseek', 28], ['Readying', 28], ['Coldeven', 28], ['Growfest', 7], ['Planting', 28], ['Flocktime', 28], ['Wealsun', 28],
        ['Richfest', 7], ['Reaping', 28], ['Goodmonth', 28], ['Harvester', 28], ['Brewfest', 7], ['Patchwall', 28], ['Ready’reat', 28], ['Sunsebb', 28],
      ]).map((m) => (m.days === 7 ? { ...m, festival: true } : m)),
      weekdays: ['Starday', 'Sunday', 'Moonday', 'Godsday', 'Waterday', 'Earthday', 'Freeday'],
      era: 'CY',
      moons: [
        { name: 'Luna', cycle: 28, offset: 0 },
        { name: 'Celene', cycle: 91, offset: 0 },
      ],
      today: { year: 576, month: 1, day: 1 },
    },
  },
  exandria: {
    label: 'Post-Divergence',
    calendar: {
      preset: 'exandria',
      months: months([
        ['Horisal', 29], ['Misuthar', 30], ['Dualahei', 30], ['Thunsheer', 31], ['Unndilar', 28], ['Brussendar', 31], ['Sydenstar', 32],
        ['Fessuran', 29], ['Quen’pillar', 27], ['Cuersaar', 29], ['Duscar', 32],
      ]),
      weekdays: ['Miresen', 'Grissen', 'Whelsen', 'Conthsen', 'Folsen', 'Yulisen', 'Da’leysen'],
      era: 'PD',
      moons: [{ name: 'Catha', cycle: 33, offset: 0 }],
      today: { year: 836, month: 0, day: 1 },
    },
  },
  earth: {
    label: 'Real-world months',
    calendar: {
      preset: 'earth',
      months: months([
        ['January', 31], ['February', 28], ['March', 31], ['April', 30], ['May', 31], ['June', 30], ['July', 31], ['August', 31],
        ['September', 30], ['October', 31], ['November', 30], ['December', 31],
      ]).map((m) => (m.name === 'February' ? { ...m, leapDays: 1 } : m)),
      leapEvery: 4,
      weekdays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
      era: '',
      moons: [{ name: 'The Moon', cycle: 29.53, offset: 0 }],
      today: { year: 1890, month: 0, day: 1 },
    },
  },
  custom: {
    label: 'My own calendar',
    calendar: {
      preset: 'custom',
      months: Array.from({ length: 12 }, (_, i) => ({ name: `Month ${i + 1}`, days: 30 })),
      weekdays: ['Firstday', 'Secondday', 'Thirdday', 'Fourthday', 'Fifthday', 'Sixthday', 'Restday'],
      era: '',
      moons: [],
      today: { year: 1, month: 0, day: 1 },
    },
  },
}

/** A month's days in an ordinary year. Only a leap-year-only festival can have none. */
const baseDays = (m: WorldCalendar['months'][number]) => (m.leapDays ? Math.max(0, m.days) : Math.max(1, m.days))

/**
 * "Real-world months" follows the real calendar: leap years by the Gregorian rules (1900 wasn't one,
 * 2000 was), the real day of the week and the real moon, unless the GM has set their own.
 */
const isEarth = (c: WorldCalendar) => c.preset === 'earth'
/** Monday is first in the real-world day names, and 1 January of year 0 was a Saturday. */
const EARTH_WEEKDAY = 5
/** A real full moon (21 January 2000, 04:40 UTC) in days since year 0, and the real month. */
const EARTH_FULL = 730505.19
const EARTH_MONTH = 29.530589

/** How far the day names are moved on (the GM's "Today is a…", or the real one). */
export const weekdayShift = (c: WorldCalendar) => c.weekdayOffset ?? (isEarth(c) ? EARTH_WEEKDAY : 0)

/** Whether a year is a leap year (every leapEvery years, counting from year 0). */
export function isLeap(c: WorldCalendar, year: number) {
  if (isEarth(c) && Math.round(c.leapEvery ?? 0) === 4) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const every = Math.round(c.leapEvery ?? 0)
  return every > 0 && ((year % every) + every) % every === 0
}

/** How many days a month has in a given year (0 for a leap-year festival in an ordinary year). */
export function monthDays(c: WorldCalendar, month: number, year: number) {
  const m = c.months[month]
  if (!m) return 0
  return baseDays(m) + (isLeap(c, year) ? Math.max(0, m.leapDays ?? 0) : 0)
}

/** Days in an ordinary (not leap) year. */
export const yearLength = (c: WorldCalendar) => c.months.reduce((n, m) => n + baseDays(m), 0) || 1
const leapExtra = (c: WorldCalendar) => (Math.round(c.leapEvery ?? 0) > 0 ? c.months.reduce((n, m) => n + Math.max(0, m.leapDays ?? 0), 0) : 0)

/** Days since day 1 of year 0. */
export function toDays(c: WorldCalendar, d: CalDate) {
  const extra = leapExtra(c)
  // Leap years before this one: 0, every, 2 × every… (and the same counting back before year 0).
  const leaps = !extra
    ? 0
    : isEarth(c) && Math.round(c.leapEvery!) === 4
      ? Math.ceil(d.year / 4) - Math.ceil(d.year / 100) + Math.ceil(d.year / 400)
      : Math.ceil(d.year / Math.round(c.leapEvery!))
  let n = d.year * yearLength(c) + leaps * extra
  for (let i = 0; i < Math.min(d.month, c.months.length); i++) n += monthDays(c, i, d.year)
  return n + d.day - 1
}

export function fromDays(c: WorldCalendar, n: number): CalDate {
  const extra = leapExtra(c)
  const start = (year: number) => toDays(c, { year, month: 0, day: 1 })
  let year = Math.floor(n / (yearLength(c) + (extra ? extra / Math.round(c.leapEvery!) : 0)))
  while (start(year) > n) year--
  while (start(year + 1) <= n) year++
  let rest = n - start(year)
  for (let month = 0; month < c.months.length; month++) {
    const days = monthDays(c, month, year)
    if (rest < days) return { year, month, day: rest + 1 }
    rest -= days
  }
  return { year, month: 0, day: 1 }
}

/** The named days (holidays) falling on a date. */
export const holidaysOn = (c: WorldCalendar, d: CalDate) => (c.holidays ?? []).filter((h) => h.month === d.month && h.day === d.day).map((h) => h.name)

const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

export const addDays = (c: WorldCalendar, d: CalDate, n: number) => fromDays(c, toDays(c, d) + n)

export function weekday(c: WorldCalendar, d: CalDate) {
  if (!c.weekdays.length) return ''
  const n = toDays(c, d) + weekdayShift(c)
  return c.weekdays[((n % c.weekdays.length) + c.weekdays.length) % c.weekdays.length]
}

const PHASES = ['🌑 New', '🌒 Waxing crescent', '🌓 First quarter', '🌔 Waxing gibbous', '🌕 Full', '🌖 Waning gibbous', '🌗 Last quarter', '🌘 Waning crescent']

/** A moon's phase on a day: full on day `offset`, new half a cycle later. The real Moon on a real-world calendar. */
export function moonPhase(moon: WorldCalendar['moons'][number], days: number, c?: WorldCalendar) {
  const real = !!c && isEarth(c) && moon.offset === 0 && Math.abs(moon.cycle - 29.53) < 0.01
  const cycle = real ? EARTH_MONTH : Math.max(1, moon.cycle)
  const t = ((((days - (real ? EARTH_FULL : moon.offset)) / cycle) % 1) + 1) % 1
  // t = 0 is full; shift so index 4 is full.
  return PHASES[Math.round(((t + 0.5) % 1) * 8) % 8]
}

/** A moon and its phase in words: "The Ember: waxing gibbous". */
export function moonWords(moon: WorldCalendar['moons'][number], days: number, c?: WorldCalendar) {
  const name = moon.name.trim()
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}: ${moonPhase(moon, days, c).replace(/^[^A-Za-z]+/, '').toLowerCase()}`
}

type Loose = Record<string, unknown>
const isLoose = (v: unknown): v is Loose => !!v && typeof v === 'object' && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const word = (v: unknown, or = '') => (typeof v === 'string' ? v : isNum(v) ? String(v) : or)
const isDate = (d: unknown): d is CalDate => isLoose(d) && isNum(d.year) && isNum(d.month) && isNum(d.day)
/** Named days and seasons: the ones with a month and day, each with a name. */
const datedList = (v: unknown) => (Array.isArray(v) ? v.flatMap((x: unknown) => (isLoose(x) && isNum(x.month) && isNum(x.day) ? [{ ...x, name: word(x.name) }] : [])) : [])

/**
 * A calendar from outside this device (someone else's backup, another device through sync, or a world
 * saved before this was checked) in a shape the app can read: months, day names and moons are lists,
 * names are words and numbers are numbers. A month that isn't one keeps its place (dates count months
 * by place) as a plain 30-day month, and anything else that can't be read is left out. A calendar
 * without months can't date anything, so it's dropped (undefined). One the app made comes back the same.
 */
export function cleanCalendar(c: unknown): WorldCalendar | undefined {
  if (!isLoose(c) || !Array.isArray(c.months) || !c.months.length) return undefined
  const out: Loose = {
    ...c,
    months: c.months.map((m: unknown, i: number) => {
      if (!isLoose(m)) return { name: word(m, `Month ${i + 1}`), days: 30 }
      const month: Loose = { ...m, name: word(m.name, `Month ${i + 1}`), days: isNum(m.days) ? m.days : 30 }
      if (m.leapDays !== undefined && !isNum(m.leapDays)) delete month.leapDays
      if (m.festival !== undefined && typeof m.festival !== 'boolean') month.festival = !!m.festival
      return month
    }),
    weekdays: Array.isArray(c.weekdays) ? c.weekdays.flatMap((w: unknown) => (typeof w === 'string' || isNum(w) ? [String(w)] : [])) : [],
    era: word(c.era),
    moons: Array.isArray(c.moons)
      ? c.moons.flatMap((m: unknown) => (isLoose(m) ? [{ ...m, name: word(m.name, 'Moon'), cycle: isNum(m.cycle) ? m.cycle : 30, offset: isNum(m.offset) ? m.offset : 0 }] : []))
      : [],
  }
  if (c.preset !== undefined && typeof c.preset !== 'string') delete out.preset
  if (c.leapEvery !== undefined && !isNum(c.leapEvery)) delete out.leapEvery
  if (c.weekdayOffset !== undefined && !isNum(c.weekdayOffset)) delete out.weekdayOffset
  if (c.today !== undefined && !isDate(c.today)) delete out.today
  if (c.holidays !== undefined) out.holidays = datedList(c.holidays)
  if (c.seasons !== undefined) out.seasons = datedList(c.seasons)
  return out as unknown as WorldCalendar
}

/** Whether a calendar is the shape dates are read with (cheap, so most calendars needn't be cleaned). */
const readable = (c: WorldCalendar) => Array.isArray(c.months) && c.months.every(isLoose) && Array.isArray(c.weekdays)

/**
 * A date as this calendar has it: a day the month doesn't have (the 22nd of a seven-day feast, a leap
 * day in an ordinary year, after another calendar was picked) is counted on to the real day it falls
 * on, the same one the timeline and every sum put it on. A real date comes back as it is.
 */
export function realDate(c: WorldCalendar, d: CalDate): CalDate {
  return c.months[d.month] && (d.day > monthDays(c, d.month, d.year) || d.day < 1) ? fromDays(c, toDays(c, d)) : d
}

export function formatDate(c: WorldCalendar | undefined, d: CalDate | undefined, withWeekday = true) {
  // A calendar that came from elsewhere can be the wrong shape: it's read as cleaned rather than failing.
  if (c && !readable(c)) c = cleanCalendar(c)
  if (!c || !d) return ''
  d = realDate(c, d)
  const m = c.months[d.month]
  if (!m) return `${d.year}`
  const wd = withWeekday ? weekday(c, d) : ''
  // One-day months and festivals read better without a day number; longer festivals count their days.
  const day = monthDays(c, d.month, d.year) <= 1 ? m.name : m.festival ? `${ordinal(d.day)} day of ${m.name}` : `${d.day} ${m.name}`
  return `${wd ? `${wd}, ` : ''}${day} ${d.year}${c.era ? ` ${c.era}` : ''}`
}

/** A date in a few words for a phone's top bar: "14 Leafrot" (no weekday or year). */
export function shortDate(c: WorldCalendar, d: CalDate) {
  d = realDate(c, d)
  const m = c.months[d.month]
  if (!m) return `${d.year}`
  return monthDays(c, d.month, d.year) <= 1 ? m.name : `${d.day} ${m.name}`
}

/**
 * An event's dates: one date, or "6 Bloomtide to 20 Frostcall 2994 AW" for one that lasted a while
 * (the year is said once when both ends share it).
 */
export function formatSpan(c: WorldCalendar | undefined, from: CalDate | undefined, to: CalDate | undefined, withWeekday = false) {
  const start = formatDate(c, from, withWeekday)
  if (!c || !from || !to || toDays(c, to) <= toDays(c, from)) return start
  const end = formatDate(c, to, withWeekday)
  const tail = ` ${from.year}${c.era ? ` ${c.era}` : ''}`
  return `${from.year === to.year && start.endsWith(tail) ? start.slice(0, -tail.length) : start} to ${end}`
}

/**
 * Pick a year, month and day on the world's calendar. An empty one with `from` (an event's end starts
 * from its start) fills the rest from that date; with none, nothing is made up: the date is given only
 * once the day, the month and the year are all picked, and until then `onPart` hears what is (a year
 * alone, say, which an event keeps in its words).
 */
export function CalDateInput({
  calendar,
  value: given,
  from,
  onChange,
  onPart,
  sayYear,
}: {
  calendar: WorldCalendar
  value?: CalDate
  /** Where an empty one starts from when a part is picked. */
  from?: CalDate
  onChange: (d: CalDate | undefined) => void
  /** The parts picked so far while the date isn't whole (nothing once it is). */
  onPart?: (p: Partial<CalDate>) => void
  /** Writes “year” before the year's box, where nothing else says what the number is. */
  sayYear?: boolean
}) {
  const [draft, setDraft] = useState<Partial<CalDate>>({})
  const value = given && realDate(calendar, given)
  // Taking a part out of a whole date leaves the other two in the boxes: picking it again fills them in, not `from`'s.
  const base = value ?? (from && { ...from, ...draft })
  // What the boxes show, and the month and year the lists of days and months are drawn for.
  const shown: Partial<CalDate> = value ?? draft
  const d: CalDate = base ?? { year: draft.year ?? calendar.today?.year ?? 1, month: draft.month ?? 0, day: draft.day ?? 1 }
  // A leap-year-only festival in an ordinary year moves on to the next month.
  const fit = (x: CalDate): CalDate => {
    for (let i = 0; i < calendar.months.length; i++) {
      const month = (x.month + i) % calendar.months.length
      const days = monthDays(calendar, month, x.year)
      if (days > 0) return { ...x, month, day: Math.min(Math.max(1, i ? 1 : x.day), days) }
    }
    return x
  }
  const pick = (part: Partial<CalDate>, refit: boolean) => {
    if (base) {
      setDraft({})
      return onChange(refit ? fit({ ...base, ...part }) : { ...base, ...part })
    }
    const next = { ...draft, ...part }
    if (next.day !== undefined && next.month !== undefined && next.year !== undefined) {
      setDraft({})
      onPart?.({})
      return onChange(fit(next as CalDate))
    }
    setDraft(next)
    onPart?.(next)
  }
  const clear = (part: keyof CalDate) => {
    // Clearing the day of “14 Ashfall 612” leaves the month and the year (an event keeps them in its words), never nothing.
    const next: Partial<CalDate> = value ? { year: value.year, month: value.month, day: value.day } : { ...draft }
    if (value) onChange(undefined)
    delete next[part]
    setDraft(next)
    onPart?.(next)
  }
  return (
    <span className="row cal-input">
      <select value={shown.day ?? ''} onChange={(e) => (e.target.value ? pick({ day: Number(e.target.value) }, false) : clear('day'))} aria-label="Day">
        <option value="">Day</option>
        {Array.from({ length: Math.max(1, monthDays(calendar, d.month, d.year)) }, (_, i) => (
          <option key={i} value={i + 1}>
            {i + 1}
          </option>
        ))}
      </select>
      <select value={shown.month ?? ''} onChange={(e) => (e.target.value === '' ? clear('month') : pick({ month: Number(e.target.value) }, true))} aria-label="Month">
        <option value="">Month</option>
        {calendar.months.map((m, i) =>
          monthDays(calendar, i, d.year) > 0 || i === d.month ? (
            <option key={i} value={i}>
              {m.name}
            </option>
          ) : null,
        )}
      </select>
      <span className="cal-year">
        {sayYear && <span className="muted">year</span>}
        <input
          type="number"
          className="year-input"
          value={shown.year ?? ''}
          placeholder="Year"
          onChange={(e) => (e.target.value === '' ? clear('year') : pick({ year: Math.round(Number(e.target.value)) }, true))}
          aria-label="Year"
        />
        {calendar.era && <span className="muted">{calendar.era}</span>}
      </span>
      {!value && !onPart && Object.keys(draft).length > 0 && <span className="muted small">Pick the day, the month and the year.</span>}
    </span>
  )
}

/** “12 months, 7 day names, 4 holidays, 4 seasons, 2 moons and today's date (Coinday, 14 Ashfall 3011 AW)”: what a calendar holds, for the question before it goes. */
export function calendarHolds(c: WorldCalendar) {
  const n = (count: number, one: string, many = `${one}s`) => (count ? `${count} ${count === 1 ? one : many}` : '')
  const parts = [
    n(c.months.length, 'month'),
    n(c.weekdays.length, 'day name'),
    n(c.holidays?.length ?? 0, 'holiday'),
    n(c.seasons?.length ?? 0, 'season'),
    n(c.moons.length, 'moon'),
    c.today ? `today’s date (${formatDate(c, c.today)})` : '',
  ].filter(Boolean)
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] ?? 'nothing'
}

/**
 * Takes a month out of the calendar at once; the note says what went with it, and has the Undo
 * (JOURNEYS-36). Dates store the month's place in the list, so everything dated after it is moved up to
 * keep reading the same month; anything dated inside it loses its calendar date (a date written by hand
 * stays), and holidays in it go. Undo puts back the calendar, the GM's own dates and every date it
 * changed, in one go.
 */
async function removeMonth(world: World, shown: WorldCalendar, i: number) {
  let lost: (string | false | undefined)[] = []
  let name = ''
  const events = await db.entities.where({ worldId: world.id }).filter((e) => e.eventWhen?.month === i).count()
  const sessions = await db.sessions.where({ worldId: world.id }).filter((x) => x.worldDate?.month === i).count()
  const inside = events + sessions
  const was = await changeCalendar(world.id, (w) => {
    // From the calendar as it is saved, and only the month that was pressed.
    const c = w.calendar
    if (!c || c.months.length < 2 || c.months[i]?.name !== shown.months[i]?.name) return undefined
    name = c.months[i].name
    const holidays = (c.holidays ?? []).filter((h) => h.month === i).length
    lost = [
      inside > 0 && `${inside} dated event${inside === 1 ? '' : 's'} or session${inside === 1 ? '' : 's'} in it lost ${inside === 1 ? 'its' : 'their'} calendar date`,
      holidays > 0 && `${holidays} holiday${holidays === 1 ? '' : 's'} in it went too`,
      c.today?.month === i && 'today moved to the first day of the month after',
    ].filter(Boolean)
    const up = <T extends { month: number }>(d: T): T => (d.month > i ? { ...d, month: d.month - 1 } : d)
    const last = c.months.length - 2
    return {
      calendar: {
        ...c,
        months: c.months.filter((_, j) => j !== i),
        holidays: c.holidays?.filter((h) => h.month !== i).map(up),
        // (a season that began in it begins with the month after)
        seasons: c.seasons?.map((s) => (s.month === i ? { ...s, month: Math.min(i, last), day: 1 } : up(s))),
        today: c.today && (c.today.month === i ? { ...c.today, month: Math.min(i, last), day: 1 } : up(c.today)),
      },
      move: (d) => (d.month === i ? undefined : up(d)),
    }
  })
  if (!was) return
  toast(`Month “${name}” removed.${lost.length ? ` ${lost.join('; ')}.`.replace(/^ ./, (x) => x.toUpperCase()) : ''}`, () => putCalendarBack(was))
}

/** The most days a month may be given: the Month view draws a box for each. */
const MOST_DAYS = 1000

/** A calendar the GM made (or one of an example world), as against one of the ready-made ones. */
const handMade = (c: WorldCalendar | undefined) => !!c && (!c.preset || c.preset === 'custom')

/** A fold that may start open; after that only the person opens and closes it, whatever is typed in it. */
function OpenOnce({ open, children }: { open: boolean; children: ReactNode }) {
  const [start] = useState(open)
  return <details open={start || undefined}>{children}</details>
}

/**
 * A number box that leaves what is being typed alone: an emptied box stays empty until it is left, and
 * 28 typed over 30 is never 1, 12 or 18 on the way. A number the box may hold is saved as it is typed;
 * leaving the box tidies the rest (too big becomes `max`, nothing at all goes back to what it was).
 */
function NumberBox({ value, min, max, any, onCommit, ...rest }: { value: number; min: number; max: number; any?: boolean; onCommit: (n: number) => unknown; 'aria-label': string; title?: string }) {
  const [typed, setTyped] = useState<string>()
  const read = (s: string) => (s.trim() === '' || !Number.isFinite(Number(s)) ? undefined : any ? Number(s) : Math.round(Number(s)))
  return (
    <input
      {...rest}
      type="number"
      min={min}
      max={max}
      step={any ? 'any' : undefined}
      className="year-input"
      value={typed ?? value}
      onChange={(e) => {
        setTyped(e.target.value)
        const n = read(e.target.value)
        if (n !== undefined && n >= min && n <= max && n !== value) void onCommit(n)
      }}
      onBlur={() => {
        const n = typed === undefined ? undefined : read(typed)
        setTyped(undefined)
        if (n === undefined) return
        const kept = Math.min(max, Math.max(min, n))
        if (kept !== value) void onCommit(kept)
      }}
    />
  )
}

/** World settings: choose or build the calendar. */
export function CalendarEditor({ world }: { world: World }) {
  // Read as cleaned, so a calendar that came in the wrong shape can still be seen to and put right here.
  const c = cleanCalendar(world.calendar)
  const { ask, dialog } = useReview()
  /**
   * Another calendar, or none: asks first in the app's own dialog, saying what goes, then keeps a
   * hand-made calendar in the GM's own settings (gmScreen, which players are never sent) so “My own
   * calendar” brings it back, and Undo puts back the calendar and the world's date exactly as they were.
   */
  const pick = async (key: string) => {
    const p = key ? CALENDAR_PRESETS[key] : undefined
    if (key && !p) return
    const own = world.gmScreen?.ownCalendar
    const next = !p ? undefined : key === 'custom' && own ? structuredClone(own) : structuredClone(p.calendar)
    if (c) {
      const answer = await ask(
        p
          ? {
              title: `Switch to ${p.label}?`,
              note: `This replaces ${calendarHolds(c)}. Dates already set on events and sessions keep their day and their year, and go from the first month to the first, the second to the second, past any feasts between months. A day the new month doesn’t have is counted on into the next.${key === 'custom' && own ? ' Your own calendar comes back as you last had it.' : ''} Undo puts it all back.`,
              confirm: 'Switch calendar',
            }
          : {
              title: 'Stop using a calendar?',
              note: `This takes away ${calendarHolds(c)}. Dates already set on events stay, but are shown without month names. Undo puts it all back.`,
              confirm: 'Stop using it',
            },
      )
      if (answer !== 'ok') return
    }
    const keep = handMade(c) && c ? c : undefined
    const before = await changeCalendar(world.id, (w) => {
      const was = cleanCalendar(w.calendar)
      return {
        calendar: next,
        move: was && next ? toCalendar(was, next) : (d) => d,
        ...(keep ? { gmScreen: { ownCalendar: structuredClone(w.calendar ?? keep) } } : {}),
      }
    })
    if (!before) return
    if (c)
      toast(p ? `The calendar is now ${p.label}.` : 'This world has no calendar now.', () =>
        // Only the dates and the kept calendar go back in the GM's own settings: anything else changed there meanwhile stays.
        putCalendarBack(before, keep ? ['ownCalendar'] : []),
      )
  }
  // On the calendar as it is saved, so two boxes changed one after the other are both kept.
  const change = (patch: Partial<WorldCalendar> | ((now: WorldCalendar) => Partial<WorldCalendar>)) =>
    c &&
    db.worlds
      .where('id')
      .equals(world.id)
      .modify((w) => {
        const now = cleanCalendar(w.calendar) ?? c
        w.calendar = { ...now, ...(typeof patch === 'function' ? patch(now) : patch) }
        w.updatedAt = Date.now()
      })
  /** Where a row drawn at `i` is in the list as it is saved now (one above it may have gone since it was drawn), or -1. */
  const placeNow = <T,>(now: T[], drawn: T[], i: number) => {
    const was = JSON.stringify(drawn[i])
    if (JSON.stringify(now[i]) === was) return i
    const at = now.findIndex((x) => JSON.stringify(x) === was)
    // (changed a moment ago itself: it is still where it was, unless the list is another length)
    return at >= 0 ? at : now.length === drawn.length ? i : -1
  }
  /** Changes one month, holiday, season or moon in the list as it is saved, never writing back the list as it was drawn. */
  const row = <K extends 'months' | 'holidays' | 'seasons' | 'moons'>(key: K, i: number, fn: (x: NonNullable<WorldCalendar[K]>[number]) => NonNullable<WorldCalendar[K]>[number]) => {
    type Row = NonNullable<WorldCalendar[K]>[number]
    return change((now) => {
      const list = [...((now[key] ?? []) as Row[])]
      const at = placeNow(list, (c?.[key] ?? []) as Row[], i)
      if (at >= 0) list[at] = fn(list[at])
      return { [key]: list } as Partial<WorldCalendar>
    })
  }
  /** Removes a holiday, season or moon at once, with Undo putting it back in its place. */
  const takeOut = (key: 'holidays' | 'seasons' | 'moons', i: number, what: string) => {
    const list: { name: string }[] = c?.[key] ?? []
    const item = list[i]
    if (!item) return
    change((now) => {
      const left: { name: string }[] = [...(now[key] ?? [])]
      const at = placeNow(left, list, i)
      if (at >= 0) left.splice(at, 1)
      return { [key]: left }
    })
    toast(`${what} “${item.name}” removed`, () =>
      db.worlds
        .where('id')
        .equals(world.id)
        .modify((w) => {
          if (!w.calendar) return
          const now: { name: string }[] = [...(w.calendar[key] ?? [])]
          now.splice(Math.min(i, now.length), 0, item)
          w.calendar = { ...w.calendar, [key]: now }
          w.updatedAt = Date.now()
        }),
    )
  }
  /** A month one place earlier or later. The focus goes with it, so pressing again moves the same month on. */
  const shift = async (button: HTMLElement, i: number, dir: 1 | -1) => {
    const rows = button.closest('details')
    const name = c?.months[i]?.name
    if (name === undefined || !(await moveMonth(world.id, name, i, dir))) return
    setMoved({ rows, at: i + dir, dir })
  }
  const [moved, setMoved] = useState<{ rows: Element | null; at: number; dir: 1 | -1 }>()
  useEffect(() => {
    if (!moved) return
    const pair = moved.rows?.querySelectorAll<HTMLElement>('.month-order')[moved.at]?.querySelectorAll('button')
    // (at the end of the year the arrow that got it there is off: the other one takes the focus)
    const [first, second] = moved.dir < 0 ? [pair?.[0], pair?.[1]] : [pair?.[1], pair?.[0]]
    ;(first && !first.disabled ? first : second)?.focus()
  }, [moved])
  const [weekdays, setWeekdays] = useState<string | null>(null)
  return (
    <section>
      <h2>
        <Ico as={CalendarBlank} /> Set up the calendar <Help topic="calendar" />
      </h2>
      {dialog}
      <div className="row wrap">
        <select aria-label="Which calendar" value={c?.preset ?? (c ? 'custom' : '')} onChange={(e) => void pick(e.target.value)}>
          <option value="">No calendar (dates are free text)</option>
          {Object.entries(CALENDAR_PRESETS).map(([k, p]) => (
            <option key={k} value={k}>
              {p.label}
            </option>
          ))}
        </select>
      </div>
      {c && (
        <div className="form calendar-editor">
          <label>
            <span>
              Today in the world <Help topic="worldToday" />
            </span>
            <CalDateInput calendar={c} value={c.today} onChange={(today) => change({ today })} sayYear />
          </label>
          {c.weekdays.length > 0 && c.today && (
            <label className="inline-check small">
              Today is a
              <select
                value={weekday(c, c.today)}
                onChange={(e) => {
                  const want = c.weekdays.indexOf(e.target.value)
                  const n = toDays(c, c.today!)
                  change({ weekdayOffset: (((want - n) % c.weekdays.length) + c.weekdays.length) % c.weekdays.length })
                }}
              >
                {c.weekdays.map((w) => (
                  <option key={w}>{w}</option>
                ))}
              </select>
            </label>
          )}
          <div className="grid-2">
            <label>
              Written after the year
              <DraftText value={c.era ?? ''} onCommit={(era) => change({ era })} placeholder="e.g. DR" />
            </label>
            <label>
              Day names, in order (comma separated)
              <input
                value={weekdays ?? c.weekdays.join(', ')}
                onFocus={() => setWeekdays(c.weekdays.join(', '))}
                onChange={(e) => {
                  setWeekdays(e.target.value)
                  change({ weekdays: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })
                }}
                onBlur={() => setWeekdays(null)}
                placeholder="Leave empty for no day names"
              />
            </label>
          </div>
          {/* A new calendar of your own still has “Month 1”…: the months open, ready to be named. */}
          <OpenOnce key={c.preset ?? 'own'} open={c.months.every((m, i) => m.name === `Month ${i + 1}`)}>
            <summary>
              Months and festivals ({c.months.length}, {yearLength(c)} days a year{leapExtra(c) ? `, ${yearLength(c) + leapExtra(c)} in a leap year` : ''})
            </summary>
            <label className="inline-check small">
              Leap year every
              <NumberBox value={c.leapEvery ?? 0} min={0} max={10000} onCommit={(n) => change({ leapEvery: n || undefined })} aria-label="Leap year every how many years" />
              years (0 for none) <Help topic="leapYears" />
            </label>
            {c.months.map((m, i) => (
              <div key={i} className="row field-row wrap cal-row">
                <DraftText value={m.name} onCommit={(name) => row('months', i, (x) => ({ ...x, name }))} aria-label="Month name" />
                <NumberBox value={m.days} min={m.leapDays ? 0 : 1} max={MOST_DAYS} onCommit={(days) => row('months', i, (x) => ({ ...x, days }))} aria-label="Days" />
                <span className="muted small">days</span>
                {!!c.leapEvery && (
                  <>
                    <span className="muted small">+</span>
                    <NumberBox
                      value={m.leapDays ?? 0}
                      min={0}
                      max={MOST_DAYS}
                      onCommit={(n) => row('months', i, (x) => ({ ...x, leapDays: n || undefined, days: n ? x.days : Math.max(1, x.days) }))}
                      aria-label="Extra days in a leap year"
                      title="Extra days in a leap year"
                    />
                    <span className="muted small">in a leap year</span>
                  </>
                )}
                <label className="inline-check small" title="A festival between months: its days read “Midwinter” or “3rd day of Needfest”">
                  <input
                    type="checkbox"
                    checked={!!m.festival}
                    onChange={(e) => {
                      const on = e.target.checked
                      void row('months', i, (x) => ({ ...x, festival: on || undefined }))
                    }}
                  />
                  festival
                </label>
                <span className="month-order">
                  <button type="button" className="ghost" aria-label={`Move ${m.name} earlier in the year`} title="Earlier in the year. Dates in it move with it." disabled={i === 0} onClick={(e) => shift(e.currentTarget, i, -1)}>
                    <Ico as={ArrowUp} />
                  </button>
                  <button type="button" className="ghost" aria-label={`Move ${m.name} later in the year`} title="Later in the year. Dates in it move with it." disabled={i === c.months.length - 1} onClick={(e) => shift(e.currentTarget, i, 1)}>
                    <Ico as={ArrowDown} />
                  </button>
                </span>
                <button type="button" className="ghost" aria-label={`Remove month ${i + 1}`} disabled={c.months.length < 2} onClick={() => void onePress(`month:${world.id}`, () => removeMonth(world, c, i))}>
                  ×
                </button>
              </div>
            ))}
            <button type="button" onClick={() => change((now) => ({ months: [...now.months, { name: `Month ${now.months.length + 1}`, days: 30 }] }))}>
              + Month
            </button>
          </OpenOnce>
          <details>
            <summary>Holidays ({c.holidays?.length ?? 0})</summary>
            <p className="muted small">Named days that come round every year. They show with the date and on the calendar.</p>
            {(c.holidays ?? []).map((h, i) => (
              <div key={i} className="row field-row wrap cal-row">
                <DraftText value={h.name} onCommit={(name) => row('holidays', i, (x) => ({ ...x, name }))} aria-label="Holiday name" />
                <select
                  value={h.day}
                  onChange={(e) => {
                    const to = e.target.value
                    void row('holidays', i, (x) => ({ ...x, day: Number(to) }))
                  }}
                  aria-label="Day"
                >
                  {Array.from({ length: Math.max(1, baseDays(c.months[h.month] ?? { name: '', days: 1 }) + (c.months[h.month]?.leapDays ?? 0)) }, (_, d) => (
                    <option key={d} value={d + 1}>
                      {d + 1}
                    </option>
                  ))}
                </select>
                <select
                  value={h.month}
                  onChange={(e) => {
                    const to = e.target.value
                    void row('holidays', i, (x) => ({ ...x, month: Number(to), day: 1 }))
                  }}
                  aria-label="Month"
                >
                  {c.months.map((m, j) => (
                    <option key={j} value={j}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <button type="button" className="ghost" aria-label={`Remove ${h.name}`} onClick={() => takeOut('holidays', i, 'Holiday')}>
                  ×
                </button>
              </div>
            ))}
            <button type="button" onClick={() => change((now) => ({ holidays: [...(now.holidays ?? []), { name: 'Holiday', month: now.today?.month ?? 0, day: now.today?.day ?? 1 }] }))}>
              + Holiday
            </button>
          </details>
          <details>
            <summary>Seasons and weather ({c.seasons?.length ?? 0} seasons)</summary>
            <p className="muted small">
              Each season runs from the day it starts until the next one. The season and the climate decide the weather you roll. <Help topic="seasons" />
            </p>
            <label className="inline-check small">
              Climate
              <select value={world.climate ?? 'temperate'} onChange={(e) => db.worlds.update(world.id, { climate: e.target.value as never, updatedAt: Date.now() })}>
                {CLIMATES.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="inline-check small">
              <input type="checkbox" checked={weatherFollows({ calendar: { ...c, today: c.today ?? { year: 1, month: 0, day: 1 } }, weather: world.weather })} onChange={(e) => change({ dailyWeather: e.target.checked })} /> New weather each
              morning <Help topic="dailyWeather" />
            </label>
            {(c.seasons ?? []).map((s, i) => (
              <div key={i} className="row field-row wrap cal-row">
                <DraftText value={s.name} onCommit={(name) => row('seasons', i, (x) => ({ ...x, name }))} aria-label="Season name" />
                <span className="muted small">starts</span>
                <select
                  value={s.day}
                  onChange={(e) => {
                    const to = e.target.value
                    void row('seasons', i, (x) => ({ ...x, day: Number(to) }))
                  }}
                  aria-label="Day"
                >
                  {Array.from({ length: Math.max(1, baseDays(c.months[s.month] ?? { name: '', days: 1 })) }, (_, d) => (
                    <option key={d} value={d + 1}>
                      {d + 1}
                    </option>
                  ))}
                </select>
                <select
                  value={s.month}
                  onChange={(e) => {
                    const to = e.target.value
                    void row('seasons', i, (x) => ({ ...x, month: Number(to), day: 1 }))
                  }}
                  aria-label="Month"
                >
                  {c.months.map((m, j) => (
                    <option key={j} value={j}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <span className="muted small">weather like</span>
                <select
                  value={s.feel}
                  onChange={(e) => {
                    const to = e.target.value
                    void row('seasons', i, (x) => ({ ...x, feel: to as never }))
                  }}
                  aria-label="Weather like"
                >
                  {FEELS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.icon} {f.label}
                    </option>
                  ))}
                </select>
                <button type="button" className="ghost" aria-label={`Remove ${s.name}`} onClick={() => takeOut('seasons', i, 'Season')}>
                  ×
                </button>
              </div>
            ))}
            <div className="row wrap">
              <button type="button" onClick={() => change((now) => ({ seasons: [...(now.seasons ?? []), { name: 'Season', month: now.today?.month ?? 0, day: 1, feel: 'spring' }] }))}>
                + Season
              </button>
              <button
                type="button"
                className="ghost"
                onClick={async () => {
                  // No question: Undo puts back the seasons as they were, leaving the rest of the calendar be.
                  const was = c.seasons
                  await change({ seasons: usualSeasons(c) })
                  if (was?.length)
                    toast('Your seasons are now the usual four.', () =>
                      db.worlds
                        .where('id')
                        .equals(world.id)
                        .modify((w) => {
                          if (!w.calendar) return
                          w.calendar = { ...w.calendar, seasons: was }
                          w.updatedAt = Date.now()
                        }),
                    )
                }}
              >
                Use the usual four
              </button>
            </div>
          </details>
          <details>
            <summary>Moons ({c.moons.length})</summary>
            {c.moons.map((m, i) => (
              <div key={i} className="row field-row wrap cal-row">
                <DraftText value={m.name} onCommit={(name) => row('moons', i, (x) => ({ ...x, name }))} aria-label="Moon name" />
                <NumberBox value={m.cycle} min={1} max={100000} any onCommit={(cycle) => row('moons', i, (x) => ({ ...x, cycle }))} aria-label="Days per cycle" />
                <span className="muted small">days round</span>
                <span className="muted small">full on</span>
                <CalDateInput
                  calendar={c}
                  value={fromDays(c, Math.round(m.offset))}
                  onChange={(d) => d && row('moons', i, (x) => ({ ...x, offset: toDays(c, d) }))}
                />
                <button
                  type="button"
                  className="small"
                  title="Make today a full moon"
                  onClick={() => c.today && row('moons', i, (x) => ({ ...x, offset: toDays(c, c.today!) }))}
                >
                  Today
                </button>
                <button type="button" className="ghost" aria-label={`Remove ${m.name}`} onClick={() => takeOut('moons', i, 'Moon')}>
                  ×
                </button>
              </div>
            ))}
            <button type="button" onClick={() => change((now) => ({ moons: [...now.moons, { name: 'Moon', cycle: 30, offset: 0 }] }))}>
              + Moon
            </button>
          </details>
        </div>
      )}
    </section>
  )
}

/** Days from a date to the same day number in the next ordinary month (festivals and leap-only months are skipped, short months clamp). */
function daysToNextMonth(c: WorldCalendar, d: CalDate) {
  let m = d.month
  let y = d.year
  for (let tries = 0; tries <= c.months.length; tries++) {
    m++
    if (m >= c.months.length) {
      m = 0
      y++
    }
    if (!c.months[m].festival && monthDays(c, m, y) > 0) break
  }
  const len = monthDays(c, m, y)
  return len ? Math.max(1, toDays(c, { year: y, month: m, day: Math.min(d.day, len) }) - toDays(c, d)) : 30
}

/** The same back to the same day number of the month before: a negative number of days. */
function daysToLastMonth(c: WorldCalendar, d: CalDate) {
  let m = d.month
  let y = d.year
  for (let tries = 0; tries <= c.months.length; tries++) {
    m--
    if (m < 0) {
      m = c.months.length - 1
      y--
    }
    if (!c.months[m].festival && monthDays(c, m, y) > 0) break
  }
  const len = monthDays(c, m, y)
  return len ? Math.min(-1, toDays(c, { year: y, month: m, day: Math.min(d.day, len) }) - toDays(c, d)) : -30
}

/**
 * Today's date in the world, its moons, and (for the GM) buttons to move time on, each with Undo.
 */
export function WorldToday({ world, isGM }: { world: World; isGM: boolean }) {
  const c = cleanCalendar(world.calendar)
  if (!c?.today) return null
  const days = toDays(c, c.today)
  const move = (n: number) => moveWorldDate(world.id, n)
  const week = c.weekdays.length || 10
  const season = seasonOn(c, c.today)
  return (
    <div className="world-today">
      <span>
        <Ico as={CalendarBlank} /> <strong>{formatDate(c, c.today)}</strong> <Help topic="worldToday" />
      </span>
      {season && (
        <span className="small">
          {seasonIcon(season)} {season.name}
        </span>
      )}
      <TodaysWeather world={world} isGM={isGM} />
      {holidaysOn(c, c.today).map((h) => (
        <span key={h} className="holiday small">
          <Ico as={Confetti} /> {h}
        </span>
      ))}
      {c.moons.map((m) => (
        <span key={m.name} className="muted small">
          <Ico as={Moon} /> {moonWords(m, days, c)}
        </span>
      ))}
      {isGM && (
        <span className="row wrap">
          {/* Back a month and a week too, the same move with its Undo (the owner's answer 16h). */}
          <button className="small" onClick={() => move(daysToLastMonth(c, c.today!))} title="Back to the same day of the month before">
            −1 month
          </button>
          <button className="small" onClick={() => move(-week)} title={`Back a ${c.weekdays.length ? 'week' : 'tenday'}`}>
            −1 {c.weekdays.length ? 'week' : 'tenday'}
          </button>
          <button className="small" onClick={() => move(-1)} title="Back a day">
            −1 day
          </button>
          <button className="small" onClick={() => move(1)}>
            +1 day
          </button>
          <button className="small" onClick={() => move(week)}>
            +1 {c.weekdays.length ? 'week' : 'tenday'}
          </button>
          <button className="small" onClick={() => move(daysToNextMonth(c, c.today!))} title="The same day of the next month">
            +1 month
          </button>
        </span>
      )}
      <AheadLine world={world} />
    </div>
  )
}

/**
 * Today's weather, and for the GM: roll it again, write their own ("A red mist"), or go back to the
 * day's own. When the weather follows the date, a new day brings its own; otherwise last rolled reads
 * as "Last: …" once the date moves.
 */
export function TodaysWeather({ world, isGM }: { world: World; isGM: boolean }) {
  // A world with no game has readers, not players.
  const building = buildingWorlds.has(world.id)
  const [writing, setWriting] = useState(false)
  const [text, setText] = useState('')
  const c = cleanCalendar(world.calendar)
  if (!c?.today) return null
  const weather = world.weather
  const stale = !!weather?.on && toDays(c, weather.on) !== toDays(c, c.today)
  const own = !!world.gmScreen?.weatherDays?.[dayKey(c.today)]
  const follows = weatherFollows(world)
  const set = async (to: { text?: string } | null, said: string) => {
    const undo = await setTodaysWeather(world.id, to)
    toast(said, undo)
  }
  return (
    <>
      {weather?.text && (
        <span className={`small weather${stale ? ' muted' : ''}`} title={stale ? `Rolled for ${formatDate(c, weather.on, false)}` : weather.own ? 'Today’s weather, in your own words' : 'Today’s weather'}>
          <Ico as={CloudSun} /> {stale && 'Last: '}
          {weather.text}
        </span>
      )}
      {isGM && !writing && (
        <span className="row wrap weather-tools">
          <button className="ghost small" onClick={() => set({}, 'New weather rolled.')} title={`Roll today’s weather from the season and climate. ${building ? 'Readers' : 'Players'} see it.`}>
            <Ico as={CloudSun} /> {weather?.text && !stale ? 'Reroll weather' : 'Roll weather'}
          </button>
          <button className="ghost small" onClick={() => (setText(weather?.own ? weather.text : ''), setWriting(true))} title={`Type today’s weather yourself. ${building ? 'Readers' : 'Players'} see it, word for word.`}>
            Write my own
          </button>
          {own && follows && (
            <button className="ghost small" onClick={() => set(null, 'Back to the day’s own weather.')} title="Forget your reroll or words for today">
              Day’s own weather
            </button>
          )}
        </span>
      )}
      {isGM && writing && (
        <form
          className="row wrap weather-own"
          onSubmit={(e) => {
            e.preventDefault()
            if (!text.trim()) return
            void set({ text }, 'Today’s weather is in your words.')
            setWriting(false)
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="A red mist hangs over the river" aria-label="Today’s weather, in your words" autoFocus />
          <button className="small primary" disabled={!text.trim()}>
            Save
          </button>
          <button type="button" className="ghost small" onClick={() => setWriting(false)}>
            Cancel
          </button>
          <span className="muted small">Players see this, word for word.</span>
        </form>
      )}
    </>
  )
}

/**
 * "Ahead in the world": holidays and dated events in the next ten days. The GM sees GM-only events
 * marked as theirs; a player's list is made from the pages they can see (useVisibleEntities), never
 * from the GM's with rows hidden.
 */
export function AheadLine({ world, within = 10 }: { world: World; within?: number }) {
  const entities = useVisibleEntities(world.id)
  const words = useWordsHere()
  const ahead = aheadInWorld(world.calendar, entities, within).filter((a) => a.inDays > 0)
  if (!ahead.length) return null
  return (
    <span className="small ahead-line">
      <span className="muted">Ahead in the world <Help topic="aheadInWorld" />:</span>{' '}
      {ahead.slice(0, 4).map((a, i) => (
        <span key={`${a.name}-${i}`} className={a.gm ? 'gm-only' : ''}>
          {i > 0 && ' · '}
          {a.id ? <Link to={pagePath(world.id, a.id)}>{a.name}</Link> : a.name}
          {a.gm && <span className="muted"> ({words.hidden})</span>} {inDaysText(a.inDays)}
        </span>
      ))}
    </span>
  )
}


/** One month as a grid, with dated events and sessions on their days. */
export function MonthGrid({
  world,
  events,
  sessions,
  month: shown,
  onMonth,
  day: shownDay,
  onDay,
  onAdd,
}: {
  world: World
  events: Entity[]
  sessions: Session[]
  /** The month to show, when the screen keeps it (in the address, say); otherwise today's, then wherever ‹ › go. */
  month?: { year: number; month: number }
  onMonth?: (at: { year: number; month: number }) => void
  /** The day tapped, listed under the grid (the owner's answer 16f), when the screen keeps it; otherwise this grid's own. */
  day?: number
  onDay?: (day: number | undefined) => void
  /** Makes a new event on a day (the owner's own world only): “+” on each day, and in the list of the day tapped. */
  onAdd?: (on: CalDate) => void
}) {
  const c = world.calendar!
  const words = useWordsHere()
  const [own, setOwn] = useState<{ year: number; month: number }>(() => ({ year: c.today?.year ?? 1, month: c.today?.month ?? 0 }))
  const [ownDay, setOwnDay] = useState<number>()
  const at = shown && c.months[shown.month] ? shown : own
  const pickDay = onDay ?? setOwnDay
  const setAt = (m: { year: number; month: number }) => {
    if (!onDay) setOwnDay(undefined)
    // (a leap-year festival picked for a year that hasn't got it: the month after)
    let month = m.month
    for (let tries = 0; tries < c.months.length && monthDays(c, month, m.year) <= 0; tries++) month = (month + 1) % c.months.length
    ;(onMonth ?? setOwn)({ year: m.year, month })
  }
  const month = c.months[at.month] ?? c.months[0]
  const days = Math.max(1, monthDays(c, at.month, at.year))
  const picked = (onDay ? shownDay : ownDay) ?? 0
  const day0 = picked >= 1 && picked <= days ? picked : undefined
  const cols = c.weekdays.length || 10
  const first = toDays(c, { year: at.year, month: at.month, day: 1 })
  const lead = c.weekdays.length ? (((first + weekdayShift(c)) % cols) + cols) % cols : 0
  const step = (dir: 1 | -1) => {
    let m = at.month
    let y = at.year
    // Skip a leap-year-only festival in an ordinary year.
    for (let tries = 0; tries <= c.months.length; tries++) {
      m += dir
      if (m < 0) {
        m = c.months.length - 1
        y--
      } else if (m >= c.months.length) {
        m = 0
        y++
      }
      if (monthDays(c, m, y) > 0) break
    }
    setAt({ year: y, month: m })
  }
  const on = (when: CalDate | undefined, day: number) => {
    const d = when && realDate(c, when)
    return !!d && d.year === at.year && d.month === at.month && d.day === day
  }
  const isToday = (day: number) => on(c.today, day)
  // Events that lasted a while and touch this month, longest-running first, so each keeps its row from day to day as far as it can.
  const lasting = events
    .flatMap((e) => {
      if (!e.eventWhen || !e.eventEnd) return []
      const [from, to] = [toDays(c, e.eventWhen), toDays(c, e.eventEnd)]
      return to > from && to >= first && from <= first + days - 1 ? [{ e, from, to }] : []
    })
    .sort((a, b) => a.from - b.from || b.to - a.to)
    .map((x, n) => ({ ...x, n }))
  /** What is on one day of this month: the events still running, holidays, sessions and the day's own events. */
  const onDay_ = (day: number) => {
    const t = first + day - 1
    const runs = lasting.filter((x) => t >= x.from && t <= x.to)
    return {
      t,
      runs,
      evs: events.filter((e) => on(e.eventWhen, day) && !runs.some((x) => x.e.id === e.id)),
      ses: sessions.filter((s) => on(s.worldDate, day)),
      named: holidaysOn(c, { year: at.year, month: at.month, day }),
    }
  }
  return (
    <div className="month-grid-wrap">
      <div className="row spread">
        <button className="ghost" onClick={() => step(-1)} aria-label="Previous month">
          ‹
        </button>
        {/* Straight to any month of any year (HISTORY-28): from 3011 to 2981 was 360 presses of ‹. */}
        <span className="month-pick" role="group" aria-label="Month shown">
          <select aria-label="Month" value={at.month} onChange={(e) => setAt({ year: at.year, month: Number(e.target.value) })}>
            {c.months.map((m, i) =>
              monthDays(c, i, at.year) > 0 || i === at.month ? (
                <option key={i} value={i}>
                  {m.name}
                </option>
              ) : null,
            )}
          </select>
          <NumberBox value={at.year} min={-999999} max={999999} onCommit={(year) => setAt({ year, month: at.month })} aria-label="Year" />
          {c.era && <span>{c.era}</span>}
          {month.festival && <span className="muted small">festival</span>}
          {c.today && (at.year !== c.today.year || at.month !== c.today.month) && (
            <button type="button" className="small" title={`Back to ${formatDate(c, c.today, false)}`} onClick={() => setAt({ year: c.today!.year, month: c.today!.month })}>
              Today
            </button>
          )}
        </span>
        <button className="ghost" onClick={() => step(1)} aria-label="Next month">
          ›
        </button>
      </div>
      {/* As many columns as the week has days (CODE-13): held to ten, an eleventh day name wrapped to the next row and every day after it sat under the wrong name. A long week scrolls sideways where it doesn't fit. */}
      <div className="month-grid" style={cols > 10 ? { gridTemplateColumns: `repeat(${cols}, minmax(3.5em, 1fr))`, overflowX: 'auto' } : { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {c.weekdays.map((w) => (
          <div key={w} className="month-head">
            {w.slice(0, 3)}
          </div>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <div key={`x${i}`} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const day = i + 1
          const { t, runs, evs, ses, named } = onDay_(day)
          const column = (lead + i) % cols
          return (
            <div
              key={day}
              className={`month-day ${isToday(day) ? 'today' : ''} ${month.festival ? 'festival' : ''} ${day0 === day ? 'picked' : ''}`}
            >
              {/* Its tap area is the whole day (index.css), under the day's links: it lists what's on it under the grid. */}
              <button type="button" className="month-num" aria-pressed={day0 === day} aria-label={`What’s on ${day} ${month.name}${isToday(day) ? ', today' : ''}`} onClick={() => pickDay(day0 === day ? undefined : day)}>
                {day}
              </button>
              {onAdd && (
                <button type="button" className="month-add" aria-label={`New event on ${day} ${month.name}`} title="New event on this day" onClick={() => onAdd({ year: at.year, month: at.month, day })}>
                  +
                </button>
              )}
              {/* the bars first, so each keeps its row from one day to the next */}
              {runs.map(({ e, from, to, n }) => {
                // Its name is written where it starts, and again at the start of each row and of the month; in between it is only the bar.
                const withName = t === from || day === 1 || column === 0
                return (
                  <Link
                    key={e.id}
                    className={`month-item lasting c${n % 4} ${t === from ? 'from' : ''} ${t === to ? 'to' : ''} ${e.visibility === 'gm' ? 'gm' : ''}`}
                    to={`${pagePath(world.id, e.id)}`}
                    title={`${e.name}: ${formatSpan(c, e.eventWhen, e.eventEnd)}${e.visibility === 'gm' ? ` (${words.hidden})` : ''}`}
                    aria-label={withName ? undefined : `${e.name}, still going on`}
                    tabIndex={withName ? undefined : -1}
                  >
                    {withName ? <><VisibilityBadge value={e.visibility} /> {e.name}</> : '\u00a0'}
                  </Link>
                )
              })}
              {named.map((h) => (
                <span key={h} className="month-item holiday">
                  <Ico as={Confetti} /> <span className="holiday-name">{h}</span>
                </span>
              ))}
              {ses.map((s) => (
                <Link key={s.id} className="month-item session" to={`${worldPath(world.id)}/s/${s.id}`}>
                  <Ico as={DiceFive} /> #{s.number}
                </Link>
              ))}
              {evs.map((e) => (
                <Link key={e.id} className="month-item" to={`${pagePath(world.id, e.id)}`}>
                  <VisibilityBadge value={e.visibility} /> {e.name}
                </Link>
              ))}
            </div>
          )
        })}
      </div>
      {day0 && <DayList worldId={world.id} title={formatDate(c, { year: at.year, month: at.month, day: day0 })} {...onDay_(day0)} spanOf={(e) => formatSpan(c, e.eventWhen, e.eventEnd)} onClose={() => pickDay(undefined)} onAdd={onAdd && (() => onAdd({ year: at.year, month: at.month, day: day0 }))} />}
    </div>
  )
}

/**
 * Players' Common Room › Now: today in the world, in one strip. The date, the season, the weather,
 * the moons, and what's ahead (holidays, and dated events on pages they can see). Everything here is
 * already theirs: it rides on the world record and the pages they get.
 */
export function TodayInWorld({ world }: { world: World }) {
  const c = cleanCalendar(world.calendar)
  if (!c?.today) return null
  const days = toDays(c, c.today)
  const season = seasonOn(c, c.today)
  const weather = world.weather?.text && world.weather.on && toDays(c, world.weather.on) === days ? world.weather.text : ''
  return (
    <section className="card today-in-world" aria-label="Today in the world">
      <span className="today-date">
        <Ico as={CalendarBlank} /> <strong>{formatDate(c, c.today)}</strong> <Help topic="todayInWorld" />
      </span>
      {season && (
        <span className="small">
          {seasonIcon(season)} {season.name}
        </span>
      )}
      {weather && (
        <span className="small weather">
          <Ico as={CloudSun} /> {weather}
        </span>
      )}
      {holidaysOn(c, c.today).map((h) => (
        <span key={h} className="holiday small">
          <Ico as={Confetti} /> {h}
        </span>
      ))}
      {c.moons.map((m) => (
        <span key={m.name} className="muted small">
          <Ico as={Moon} /> {moonWords(m, days, c)}
        </span>
      ))}
      <AheadLine world={world} />
    </section>
  )
}
