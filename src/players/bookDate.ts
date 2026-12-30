import { db, type Campaign, type DateOption, type World } from '../db'
import { bookNextSession } from '../sessions'
import { BIN_TABLES, binSession } from '../bin'
import { dayOf, handNames, weekdayOf } from './datePlanner'

/**
 * The date planner's Book it, its Undo, and what the planner remembers for next time (SESSION-38, 46).
 */

/** Who was typed in by name, and which days and hour were on offer, the last time dates were booked or cleared. */
export interface LastPlanner {
  people: string[]
  /** Days of the week, 0 for Sunday. */
  days: number[]
  /** "19:00". */
  time: string
}

/** What to keep of a planner about to be emptied, for the next one. Nothing for one with no dates. */
export function plannerMemory(options: DateOption[]): LastPlanner | undefined {
  if (!options.length) return undefined
  const times = options.map((o) => o.at.slice(11, 16)).filter(Boolean)
  const count = (t: string) => times.filter((x) => x === t).length
  return {
    people: handNames(options),
    days: [...new Set(options.map((o) => weekdayOf(dayOf(o))))].sort(),
    time: [...new Set(times)].sort((a, b) => count(b) - count(a))[0] ?? '',
  }
}

/** The same as it comes back, read defensively (it can come from a backup or another device). */
export function lastPlanner(world: Pick<World, 'gmScreen'> | undefined, campaignId: string): LastPlanner | undefined {
  const v = world?.gmScreen?.planners?.[campaignId] as unknown
  if (!v || typeof v !== 'object') return undefined
  const p = v as Record<string, unknown>
  return {
    people: Array.isArray(p.people) ? p.people.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.slice(0, 40)) : [],
    days: Array.isArray(p.days) ? p.days.filter((x): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) < 7) : [],
    time: typeof p.time === 'string' && /^\d\d:\d\d$/.test(p.time) ? p.time : '',
  }
}

/**
 * Keeps who, which days and what hour for the next planner (SESSION-46). In the GM's own settings and
 * never on the campaign: a new field there would reach strangers with a public link.
 */
export async function rememberPlanner(worldId: string, campaignId: string, options: DateOption[]) {
  const memory = plannerMemory(options)
  if (!memory) return
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      w.gmScreen = { pages: [], rolls: [], ...w.gmScreen, planners: { ...w.gmScreen?.planners, [campaignId]: memory } }
      w.updatedAt = Date.now()
    })
}

/**
 * Book it: the day goes on the campaign's next session (made if there is none), players read it as the
 * next game, and the dates on offer are cleared. All of it or none (one transaction), so an app closed half
 * way never leaves a date with the planner still full; the same for the way back. Returns the session, and
 * a way to put it all back.
 */
export async function bookDate(campaign: Campaign, o: DateOption) {
  return db.transaction('rw', db.sessions, db.campaigns, db.worlds, async () => {
    const before = await db.campaigns.get(campaign.id)
    const had = new Map((await db.sessions.where({ campaignId: campaign.id }).toArray()).map((s) => [s.id, s.date]))
    const session = await bookNextSession(campaign.worldId, campaign.id, dayOf(o))
    // (The answers typed in by hand stay off it: it is what players read as the next game.)
    const { hand: _h, ...booked } = o
    await db.campaigns.update(campaign.id, { schedule: [], booked })
    await rememberPlanner(campaign.worldId, campaign.id, before?.schedule ?? [])
    const undo = () =>
      db.transaction('rw', BIN_TABLES, async () => {
        // One made for the booking goes to Recently deleted, in case something was written in it meanwhile.
        if (had.has(session.id)) await db.sessions.update(session.id, { date: had.get(session.id)! })
        else await binSession(session.id)
        await db.campaigns.update(campaign.id, { schedule: before?.schedule, booked: before?.booked })
      })
    return { session, made: !had.has(session.id), undo }
  })
}
