import { db, type CalDate, type Detail, type Entity, type GmScreen, type Pin, type Reputation, type Session, type World, type WorldCalendar } from './db'
import { cleanCalendar, monthDays } from './calendar'
import { dayAfter, hasTime, moveWhen } from './mapTime'
import { shiftGmDates } from './worldDate'

/**
 * Dates keep a month by its place in the calendar's list, so a list that changes has to take every date
 * in the world with it: removing a month, moving one earlier or later (HISTORY-30), and picking another
 * calendar (HISTORY-11). Every place that keeps a date is in `changeCalendar`, and only here.
 */

/** Where a date goes, or nothing when it has no day any more. */
export type MoveDate = (d: CalDate) => CalDate | undefined

/** The dates as they were, for Undo: only what was changed, so anything else edited meanwhile stays. */
export interface DatesWere {
  world: World
  events: Pick<Entity, 'id' | 'eventWhen' | 'eventEnd' | 'fields'>[]
  sessions: Pick<Session, 'id' | 'worldDate'>[]
  pins: Pick<Pin, 'id' | 'since' | 'until' | 'stages'>[]
  reputation: Pick<Reputation, 'id' | 'history'>[]
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const TABLES = () => [db.worlds, db.entities, db.sessions, db.pins, db.reputation]

/**
 * Changes the calendar and every date in the world with it, in one go, starting from what is saved.
 * `make` is given the world as it is saved and says what the calendar becomes and where a date goes, or
 * nothing to leave it all alone.
 */
export function changeCalendar(worldId: string, make: (w: World) => { calendar: WorldCalendar | undefined; move: MoveDate; gmScreen?: Partial<GmScreen> } | undefined): Promise<DatesWere | undefined> {
  return db.transaction('rw', TABLES(), async () => {
    const world = await db.worlds.get(worldId)
    const made = world && make(world)
    if (!world || !made) return undefined
    const { calendar, move } = made
    const was: DatesWere = { world, events: [], sessions: [], pins: [], reputation: [] }
    const moved = (d: CalDate | undefined) => d && move(d)
    const written = (f: Detail): Detail => {
      if (!f.when) return f
      const { when, ...rest } = f
      const to = move(when)
      return to ? { ...rest, when: to } : rest
    }
    for (const e of await db.entities.where({ worldId }).filter((e) => !!e.eventWhen || !!e.eventEnd || !!e.fields?.some?.((f) => f.when)).toArray()) {
      // An event that loses its date loses its end with it; an end inside the month goes by itself.
      const eventWhen = moved(e.eventWhen)
      const eventEnd = e.eventWhen && !eventWhen ? undefined : moved(e.eventEnd)
      const fields = e.fields?.some?.((f) => f.when) ? e.fields.map(written) : e.fields
      if (same([eventWhen, eventEnd, fields], [e.eventWhen, e.eventEnd, e.fields])) continue
      was.events.push({ id: e.id, eventWhen: e.eventWhen, eventEnd: e.eventEnd, fields: e.fields })
      await db.entities.update(e.id, { eventWhen, eventEnd, fields })
    }
    for (const x of await db.sessions.where({ worldId }).filter((x) => !!x.worldDate).toArray()) {
      const worldDate = moved(x.worldDate)
      if (same(worldDate, x.worldDate)) continue
      was.sessions.push({ id: x.id, worldDate: x.worldDate })
      await db.sessions.update(x.id, { worldDate })
    }
    // Dates on map pins (when a thing appears, is gone, moves) keep their month too.
    for (const p of (await db.pins.where({ worldId }).toArray()).filter(hasTime)) {
      const until = moveWhen(p.until, move)
      // (an earlier picture players have is theirs from the day after its last, whatever that day is now: src/mapPictures.ts)
      const since = p.picture && until && calendar ? dayAfter(calendar, until) : moveWhen(p.since, move)
      const stages = Array.isArray(p.stages) ? p.stages.map((s) => ({ ...s, at: moveWhen(s.at, move) ?? s.at })) : p.stages
      if (same([since, until, stages], [p.since, p.until, p.stages])) continue
      was.pins.push({ id: p.id, since: p.since, until: p.until, stages: p.stages })
      await db.pins.update(p.id, { since, until, stages })
    }
    for (const r of await db.reputation.where({ worldId }).filter((r) => !!r.history?.some?.((h) => h.when)).toArray()) {
      const history = r.history.map((h) => (h.when ? { ...h, when: move(h.when) } : h))
      if (same(history, r.history)) continue
      was.reputation.push({ id: r.id, history: r.history })
      await db.reputation.update(r.id, { history })
    }
    await db.worlds.update(worldId, {
      calendar,
      ...(world.weather?.on ? { weather: { ...world.weather, on: move(world.weather.on) } } : {}),
      // The reveal days, clocks' next slices and the GM's own weather move with every other date.
      ...(world.gmScreen || made.gmScreen ? { gmScreen: { pages: [], rolls: [], ...shiftGmDates(world.gmScreen, move), ...made.gmScreen } } : {}),
      updatedAt: Date.now(),
    })
    return was
  })
}

/** Puts back the calendar and the dates a change moved. Of the GM's own settings only the dates go back (and those named in `also`): anything else changed meanwhile, a star or a loan, stays. */
export function putCalendarBack(was: DatesWere, also: (keyof GmScreen)[] = []) {
  return db.transaction('rw', TABLES(), async () => {
    const now = Date.now()
    for (const { id, fields, ...dates } of was.events) {
      const e = await db.entities.get(id)
      if (!e) continue
      // (a detail written again since keeps what it says now)
      const back = e.fields?.some?.((f, i) => fields?.[i]?.when && fields[i].key === f.key && fields[i].value === f.value) ? e.fields.map((f, i) => (fields?.[i]?.when && fields[i].key === f.key && fields[i].value === f.value ? { ...f, when: fields[i].when } : f)) : e.fields
      await db.entities.update(id, { ...dates, fields: back, updatedAt: now })
    }
    for (const x of was.sessions) await db.sessions.update(x.id, { worldDate: x.worldDate })
    for (const { id, ...dates } of was.pins) await db.pins.update(id, dates)
    for (const r of was.reputation) {
      const days = new Map(r.history.map((h) => [h.id, h.when]))
      await db.reputation
        .where('id')
        .equals(r.id)
        .modify((x) => {
          x.history = x.history.map((h) => (days.get(h.id) ? { ...h, when: days.get(h.id) } : h))
        })
    }
    const cur = await db.worlds.get(was.world.id)
    if (!cur) return
    const g = was.world.gmScreen
    const kept = ['revealOn', 'clockFills', 'weatherDays', 'mapAges', ...also] as const
    const gmScreen = cur.gmScreen || g ? { pages: [], rolls: [], ...cur.gmScreen, ...Object.fromEntries(kept.map((k) => [k, g?.[k]])) } : cur.gmScreen
    await db.worlds.update(was.world.id, {
      calendar: was.world.calendar,
      ...(cur.weather?.on && cur.weather.text === was.world.weather?.text ? { weather: { ...cur.weather, on: was.world.weather?.on } } : {}),
      gmScreen,
      updatedAt: now,
    })
  })
}

/** Moves a month or festival one place earlier or later in the year; every date in it goes with it ("2 Ches" is still "2 Ches"). */
export function moveMonth(worldId: string, name: string, i: number, dir: 1 | -1) {
  const j = i + dir
  return changeCalendar(worldId, (w) => {
    const c = cleanCalendar(w.calendar)
    // (only the month that was pressed, from the list as it is saved now)
    if (!c || c.months[i]?.name !== name || !c.months[j]) return undefined
    const to = (month: number) => (month === i ? j : month === j ? i : month)
    const months = [...c.months]
    ;[months[i], months[j]] = [months[j], months[i]]
    const move: MoveDate = (d) => ({ ...d, month: to(d.month) })
    return { calendar: { ...c, months, today: c.today && move(c.today), holidays: c.holidays?.map((h) => ({ ...h, month: to(h.month) })), seasons: c.seasons?.map((s) => ({ ...s, month: to(s.month) })) }, move }
  })
}

/**
 * Where a date goes when the world takes another calendar (HISTORY-11). The feasts between months are
 * kept in the same list as the months, so going by the place in the list turned the 15th of the sixth
 * month into Greengrass: the first ordinary month goes to the first, the second to the second. A day of
 * a feast goes to the feast in the same gap of the new year when there is one, else to the first day of
 * the month after it. A month the new calendar has no match for is read as its last day. The day keeps
 * its number, and one its month doesn't have is counted on into the next as before (`realDate`).
 */
export function toCalendar(from: WorldCalendar, to: WorldCalendar): MoveDate {
  const plain = (c: WorldCalendar) => c.months.flatMap((m, i) => (m.festival ? [] : [i]))
  const [old, next] = [plain(from), plain(to)]
  if (!old.length || !next.length) return (d) => d
  const last = next[next.length - 1]
  return (d) => {
    if (!from.months[d.month]) return d
    const nth = old.indexOf(d.month)
    if (nth >= 0) return nth < next.length ? { ...d, month: next[nth] } : { year: d.year, month: last, day: Math.max(1, monthDays(to, last, d.year)) }
    // A feast: how many ordinary months are before it, and which feast of that gap it is.
    const before = old.filter((m) => m < d.month).length
    const nthFeast = d.month - (before ? old[before - 1] + 1 : 0)
    const start = before ? (next[before - 1] ?? last) + 1 : 0
    const feasts = to.months.flatMap((m, i) => (m.festival && i >= start && i < (next[before] ?? to.months.length) && monthDays(to, i, d.year) > 0 ? [i] : []))
    const feast = before <= next.length ? (feasts[nthFeast] ?? feasts[0]) : undefined
    if (feast !== undefined) return { year: d.year, month: feast, day: Math.min(d.day, monthDays(to, feast, d.year)) }
    return before < next.length ? { year: d.year, month: next[before], day: 1 } : { year: d.year, month: last, day: Math.max(1, monthDays(to, last, d.year)) }
  }
}
