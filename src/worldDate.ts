import { db, type CalDate, type Clock, type ClockFill, type Entity, type GmScreen, type Weather, type World, type WorldCalendar } from './db'
import { addDays, cleanCalendar, formatDate, fromDays, holidaysOn, toDays } from './calendar'
import { seeded, weatherFor } from './weather'
import { noteInPlay } from './inPlay'
import { toast, warnUntilClosed } from './undo'
import { namesRevealed } from './SecretNamesWarning'

/**
 * The one step every move of the world's date goes through: the date buttons, Skip ahead and Next
 * morning, the in-game clock passing midnight, and a day on the road. It moves the date, brings that
 * day's weather with it (when the weather follows the date), fills the progress clocks that fill by
 * themselves, reveals the pages set to appear on a world date, and says what came up, with one Undo.
 *
 * A day's weather is worked out from the world's id and the date, so it is the same on every one of
 * the GM's devices (two devices moving the date at midnight write the same thing, and never clash)
 * and going back a day brings that day's weather back. The GM's own weather for a day (a reroll, or
 * their own words) is kept in gmScreen.weatherDays, which players never get; only today's weather
 * goes to them, in World.weather. The clocks' schedules and the reveal dates live in gmScreen too.
 */

/** A date as a key: "3011-8-14" (month counted from 0). */
export const dayKey = (d: CalDate) => `${d.year}-${d.month}-${d.day}`

/** Whether the weather changes with the date: the GM's switch, or on once the world has seasons or has had weather. */
export function weatherFollows(w: Pick<World, 'calendar' | 'weather'>): boolean {
  const c = w.calendar
  if (!c?.today) return false
  if (typeof c.dailyWeather === 'boolean') return c.dailyWeather
  return !!c.seasons?.length || !!w.weather?.text
}

/** The weather on a day: the GM's own for it, if they set one, or the day's own (worked out, the same every time). */
export function weatherOn(w: Pick<World, 'id' | 'calendar' | 'climate' | 'gmScreen'>, d: CalDate): Weather {
  const own = w.gmScreen?.weatherDays?.[dayKey(d)]
  if (own?.text) return { ...own, on: d }
  return weatherFor(cleanCalendar(w.calendar), d, w.climate, seeded(`${w.id}|${dayKey(d)}`))
}

const gm = (w: World): GmScreen => (w.gmScreen = { pages: [], rolls: [], ...w.gmScreen })

/** Keeps the GM's own weather for a few dozen days around today, so the list can't grow forever. */
function trimDays(c: WorldCalendar, days: Record<string, Weather>, today: CalDate) {
  const keys = Object.keys(days)
  if (keys.length <= 60) return days
  const t = toDays(c, today)
  const far = (k: string) => {
    const [year, month, day] = k.split('-').map(Number)
    return Math.abs(toDays(c, { year, month, day }) - t)
  }
  return Object.fromEntries(keys.sort((a, b) => far(a) - far(b)).slice(0, 60).map((k) => [k, days[k]]))
}

/**
 * Today's weather by hand: a fresh roll (`text` unset) or the GM's own words, kept for today and
 * shown to players. `null` goes back to the day's own weather.
 */
export async function setTodaysWeather(worldId: string, own: { text?: string } | null) {
  let was: Pick<World, 'weather'> & { day?: Weather } = {}
  let key = ''
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const c = cleanCalendar(w.calendar)
      if (!c?.today) return
      key = dayKey(c.today)
      const g = gm(w)
      was = { weather: w.weather, day: g.weatherDays?.[key] }
      const days = { ...g.weatherDays }
      if (own === null) delete days[key]
      else days[key] = own.text?.trim() ? { text: own.text.trim(), own: true } : { ...weatherFor(c, c.today, w.climate), on: undefined }
      g.weatherDays = trimDays(c, days, c.today)
      w.weather = weatherOn(w, c.today)
      w.updatedAt = Date.now()
    })
  return () =>
    db.worlds
      .where('id')
      .equals(worldId)
      .modify((w) => {
        const g = gm(w)
        const days = { ...g.weatherDays }
        if (was.day) days[key] = was.day
        else delete days[key]
        g.weatherDays = days
        w.weather = was.weather
      })
}

/** What a move of the date brought, for the note and for its Undo. */
export interface DateStep {
  from: CalDate
  to: CalDate
  weather?: Weather
  /** Clocks to fill by so many slices (they stop when full). */
  fills: { pageId: string; clockId: string; n: number }[]
  /** GM-only pages whose day has come. */
  reveals: string[]
}

/** The part of the world record a step changes, as it was (for Undo). */
interface WorldBefore {
  today: CalDate
  weather?: Weather
  clockFills?: Record<string, ClockFill>
  revealOn?: Record<string, CalDate>
}

/**
 * Inside a change of the world record: moves today to `to` and brings the day's weather, and takes
 * the clocks and pages that are due off their lists (the pages themselves are changed after, by
 * carryOut). Going back a day changes only the date and the weather: nothing un-fills or hides again
 * (Undo does that). `weather: true` brings the day's weather even when it doesn't follow the date
 * (a day on the road always has some).
 */
export function stepWorld(w: World, to: CalDate, opts: { weather?: boolean } = {}): DateStep | undefined {
  const c = cleanCalendar(w.calendar)
  if (!c?.today) return undefined
  const from = c.today
  const follows = weatherFollows(w) || !!opts.weather
  w.calendar = { ...c, today: to }
  if (follows) w.weather = weatherOn(w, to)
  const step: DateStep = { from, to, weather: follows ? w.weather : undefined, fills: [], reveals: [] }
  const end = toDays(c, to)
  if (end <= toDays(c, from) || !w.gmScreen) return step
  const g = w.gmScreen
  if (g.clockFills) {
    const fills = { ...g.clockFills }
    for (const [clockId, f] of Object.entries(fills)) {
      const every = Math.max(1, Math.round(f.every) || 1)
      let next = toDays(c, f.next)
      let n = 0
      while (next <= end && n < 100) {
        n++
        next += every
      }
      if (!n) continue
      step.fills.push({ pageId: f.pageId, clockId, n })
      fills[clockId] = { ...f, next: fromDays(c, next) }
    }
    g.clockFills = fills
  }
  if (g.revealOn) {
    const left = { ...g.revealOn }
    for (const [pageId, d] of Object.entries(left))
      if (toDays(c, d) <= end) {
        step.reveals.push(pageId)
        delete left[pageId]
      }
    g.revealOn = left
  }
  return step
}

const snapshot = (w: World): WorldBefore => structuredClone({ today: w.calendar!.today!, weather: w.weather, clockFills: w.gmScreen?.clockFills, revealOn: w.gmScreen?.revealOn })

/** What carryOut changed on pages, as they were. */
type PagesBefore = { id: string; clocks?: Clock[]; visibility?: Entity['visibility'] }[]

/** The page half of a step: fill the clocks and reveal the pages. Returns what they were, and their names for the note. */
async function carryOut(step: DateStep) {
  const before: PagesBefore = []
  const filled: string[] = []
  const revealed: string[] = []
  const ids = [...new Set([...step.fills.map((f) => f.pageId), ...step.reveals])]
  if (!ids.length) return { before, filled, revealed }
  await db.transaction('rw', db.entities, async () => {
    for (const id of ids) {
      const e = await db.entities.get(id)
      if (!e) continue
      const was: PagesBefore[number] = { id }
      const fills = step.fills.filter((f) => f.pageId === id)
      let clocks = e.clocks
      if (fills.length && clocks) {
        clocks = clocks.map((k) => {
          const f = fills.find((x) => x.clockId === k.id)
          if (!f || k.filled >= k.segments) return k
          const next = Math.min(k.segments, k.filled + f.n)
          filled.push(`${k.name}: ${next} of ${k.segments}${next >= k.segments ? ' (it happens!)' : ''}`)
          return { ...k, filled: next }
        })
        if (clocks.some((k, i) => k !== e.clocks![i])) was.clocks = e.clocks
      }
      const reveal = step.reveals.includes(id) && e.visibility === 'gm'
      if (reveal) {
        was.visibility = e.visibility
        revealed.push(e.name)
      }
      if (!was.clocks && !was.visibility) continue
      before.push(was)
      await db.entities.update(id, { ...(was.clocks ? { clocks } : {}), ...(reveal ? { visibility: 'players' as const } : {}), updatedAt: Date.now() })
    }
  })
  return { before, filled, revealed }
}

/**
 * A page a date has just revealed may name GM-only pages in its text: the review asked when the date
 * was set (the page editor), but names can arrive afterwards (a page hidden since, a page made since,
 * text changed outside the editor). Nothing can ask on the day, the date has moved, so the GM is told
 * in a note that stays until it is closed, beside the step's own note and its Undo.
 */
export async function warnOfNames(pageIds: string[]) {
  if (!pageIds.length) return
  const shown = (await db.entities.bulkGet(pageIds)).filter((e): e is Entity => !!e && e.visibility === 'players' && !e.template)
  if (!shown.length) return
  // (the world's pages as the review at Save reads them: templates aren't pages anyone could name)
  const pages = await db.entities.where({ worldId: shown[0].worldId }).filter((e) => !e.template).toArray()
  const lines = shown.flatMap((e) => {
    const names = namesRevealed([e], pages)
    return names.length ? [`“${e.name}” names ${names.join(', ')}`] : []
  })
  if (lines.length) warnUntilClosed(`Revealed by the date, with GM-only pages named in them, so players now read those names: ${lines.join('; ')}. Undo the date, hide the page again, or take the names out.`)
}

/** Puts the world and the pages back as they were before a step. */
async function takeBack(worldId: string, was: WorldBefore, pages: PagesBefore) {
  // The pages first (one write for them all: it's all or nothing), then the world: a page is hidden
  // again before its reveal day is put back, so nothing ever finds a day waiting on a page players can
  // see (settleRevealDates in src/revealDates.ts would take such a day off).
  await db.transaction('rw', db.entities, async () => {
    for (const p of pages) await db.entities.update(p.id, { ...(p.clocks ? { clocks: p.clocks } : {}), ...(p.visibility ? { visibility: p.visibility } : {}), updatedAt: Date.now() })
  })
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const c = cleanCalendar(w.calendar)
      if (c) w.calendar = { ...c, today: was.today }
      w.weather = was.weather
      const g = gm(w)
      g.clockFills = was.clockFills
      g.revealOn = was.revealOn
      w.updatedAt = Date.now()
    })
}

/** Holidays and dated events (from the pages given) on the days a step passed through, today's included. */
async function cameUp(worldId: string, c: WorldCalendar, step: DateStep) {
  const a = toDays(c, step.from)
  const b = toDays(c, step.to)
  if (b <= a) return []
  const names: string[] = []
  for (let n = a + 1; n <= Math.min(b, a + 400); n++) names.push(...holidaysOn(c, fromDays(c, n)))
  const events = await db.entities.where({ worldId }).filter((e) => !!e.eventWhen && !e.template).toArray()
  for (const e of events) {
    const d = toDays(c, e.eventWhen!)
    if (d > a && d <= b) names.push(e.visibility === 'gm' ? `${e.name} (GM only)` : e.name)
  }
  return names
}

/** The note after a step: the new date and weather, and what came up. */
function sayStep(c: WorldCalendar, step: DateStep, what: { filled: string[]; revealed: string[]; came: string[] }, lead?: string) {
  const parts = [`${lead ? `${lead} it` : 'It'}’s now ${formatDate(c, step.to)}.`]
  if (step.weather?.text) parts.push(step.weather.text)
  if (what.came.length) parts.push(`${toDays(c, step.to) - toDays(c, step.from) > 1 ? 'Passed' : 'Today'}: ${what.came.slice(0, 4).join(', ')}${what.came.length > 4 ? '…' : ''}.`)
  if (what.filled.length) parts.push(`Clock${what.filled.length > 1 ? 's' : ''} filled: ${what.filled.join('; ')}.`)
  if (what.revealed.length) parts.push(`Players can now see: ${what.revealed.join(', ')}.`)
  return parts.join(' ')
}

/** After a step made inside a change of the world record: the pages, then a note with one Undo. */
export async function finishStep(
  worldId: string,
  step: DateStep,
  was: WorldBefore | undefined,
  /** `also`: more to put back with the same Undo (the in-game clock, after a jump). */
  /** `tell`: no note of its own, but its words handed back (`text`) for the caller's note, with the Undo. */
  opts: { quiet?: boolean; tell?: boolean; lead?: string; undo?: boolean; also?: () => unknown } = {},
): Promise<{ pages: Awaited<ReturnType<typeof carryOut>>['before']; undo?: () => Promise<unknown>; text?: string }> {
  const pages = await carryOut(step)
  let unline: (() => Promise<unknown>) | undefined
  const back = was ? async () => (await takeBack(worldId, was, pages.before), await unline?.(), await opts.also?.()) : undefined
  if (opts.quiet) return { pages: pages.before, undo: back }
  const w = await db.worlds.get(worldId)
  const c = cleanCalendar(w?.calendar)
  if (!c) return { pages: pages.before, undo: opts.tell ? back : undefined }
  const came = await cameUp(worldId, c, step)
  const text = sayStep(c, step, { ...pages, came }, opts.lead)
  if (pages.revealed.length) await warnOfNames(step.reveals)
  // A new day while a game runs is a line in What happened (JOURNEYS-20); days one after the other are one line.
  if (toDays(c, step.to) > toDays(c, step.from)) unline = await noteInPlay(worldId, `It’s now ${formatDate(c, step.to)}.`, /^- .{0,14}It’s now .*\.$/)
  if (opts.tell) return { pages: pages.before, undo: back, text }
  const undo = opts.undo !== false ? back : undefined
  toast(text, undo)
  return { pages: pages.before, undo }
}

/**
 * Moves the world's date by `days` (or to a date), with everything that comes with it and one Undo.
 * `quiet` leaves the note to the caller (a day on the road writes its own log).
 */
export async function moveWorldDate(worldId: string, days: number | CalDate, opts: { quiet?: boolean; lead?: string; weather?: boolean } = {}) {
  let step: DateStep | undefined
  let was: WorldBefore | undefined
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const c = cleanCalendar(w.calendar)
      if (!c?.today) return
      was = snapshot(w)
      step = stepWorld(w, typeof days === 'number' ? addDays(c, c.today, days) : days, { weather: opts.weather })
      w.updatedAt = Date.now()
    })
  if (!step) return undefined
  const done = await finishStep(worldId, step, was, opts)
  return { step, undo: done.undo }
}

export { snapshot as dateSnapshot }

/** "today", "tomorrow", "in 3 days". */
export const inDaysText = (n: number) => (n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`)

export interface Ahead {
  name: string
  inDays: number
  /** A GM-only page (only the GM ever gets these). */
  gm?: boolean
  /** The dated event's page, if it is one. */
  id?: string
}

/** Ahead in the world: holidays and dated events from today to `within` days on, soonest first. */
export function aheadInWorld(cal: WorldCalendar | undefined, events: Entity[], within = 10): Ahead[] {
  const c = cleanCalendar(cal)
  if (!c?.today) return []
  const t = toDays(c, c.today)
  const out: Ahead[] = []
  for (let k = 0; k <= within; k++) for (const name of holidaysOn(c, addDays(c, c.today, k))) out.push({ name, inDays: k })
  for (const e of events) {
    if (!e.eventWhen || e.template) continue
    const k = toDays(c, e.eventWhen) - t
    if (k >= 0 && k <= within) out.push({ name: e.name, inDays: k, gm: e.visibility === 'gm' || undefined, id: e.id })
  }
  return out.sort((a, b) => a.inDays - b.inDays)
}

/**
 * Taking a month out of the calendar moves every later date up a month; the dates kept in gmScreen
 * (reveal days, clocks' next slices, the GM's weather) move with them, and ones inside it go.
 */
export function shiftGmDates(g: GmScreen | undefined, up: (d: CalDate) => CalDate | undefined): GmScreen | undefined {
  if (!g) return g
  const out = { ...g }
  if (g.revealOn) out.revealOn = Object.fromEntries(Object.entries(g.revealOn).flatMap(([k, d]) => (up(d) ? [[k, up(d)!]] : [])))
  if (g.clockFills) out.clockFills = Object.fromEntries(Object.entries(g.clockFills).flatMap(([k, f]) => (up(f.next) ? [[k, { ...f, next: up(f.next)! }]] : [])))
  if (g.weatherDays)
    out.weatherDays = Object.fromEntries(
      Object.entries(g.weatherDays).flatMap(([k, v]) => {
        const [year, month, day] = k.split('-').map(Number)
        const d = up({ year, month, day })
        return d ? [[dayKey(d), v]] : []
      }),
    )
  // A map's earlier pictures: the last day of one that fell in a month that is gone keeps its year.
  if (g.mapAges)
    out.mapAges = Object.fromEntries(
      Object.entries(g.mapAges).map(([k, list]) => [
        k,
        (list ?? []).map((a) => {
          if (a?.until?.month === undefined) return a
          const d = up({ year: a.until.year, month: a.until.month, day: a.until.day ?? 1 })
          return { ...a, until: !d ? { year: a.until.year } : a.until.day === undefined ? { year: d.year, month: d.month } : d }
        }),
      ]),
    )
  return out
}

/** A progress clock fills a slice by itself every `every` days of the world's date (0: only by hand). The first one is `every` days from today. */
export async function setClockFill(worldId: string, clockId: string, pageId: string, every: number) {
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const c = cleanCalendar(w.calendar)
      if (!c?.today) return
      const g = gm(w)
      const fills = { ...g.clockFills }
      if (every > 0) fills[clockId] = { pageId, every, next: addDays(c, c.today, every) }
      else delete fills[clockId]
      g.clockFills = fills
      w.updatedAt = Date.now()
    })
}

/** A GM-only page reveals itself when the world's date reaches `on` (undefined: it doesn't). */
export async function setRevealOnDay(worldId: string, pageId: string, on: CalDate | undefined) {
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const g = gm(w)
      const left = { ...g.revealOn }
      if (on) left[pageId] = on
      else delete left[pageId]
      g.revealOn = left
      w.updatedAt = Date.now()
    })
}
