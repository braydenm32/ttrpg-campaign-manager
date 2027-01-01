import { db, newId, type Campaign, type DateOption, type Session } from './db'
import { isPlayed, localDate } from './sessions'
import { dayOf, isDayOnly } from './players/datePlanner'

/**
 * The day a group plays next, as players see it (the owner's answer to JOURNEYS-3: “The Desk's date is
 * what players see”). Players read it from `Campaign.booked`, which `player_view` sends the group and
 * keeps from a public link; the session itself is usually GM only, so its own date never reaches them.
 * So whatever sets a session's date (the Desk, the session's own details, “Make it yours”) goes through
 * here and books that day too, on the very road the date planner's Book it takes. No server change.
 *
 * A day set without the planner has no hour (`isDayOnly`): players read the day alone.
 */

const waiting = (s: Session, today: string) => !!s.date && s.date >= today && !isPlayed(s, today) && !s.startedAt

/** The campaign's next game night among its sessions: the soonest dated one not played or started yet. */
const nextDated = (sessions: Session[], today = localDate()) => sessions.filter((s) => waiting(s, today)).sort((a, b) => a.date.localeCompare(b.date) || a.number - b.number)[0]

/**
 * What players should read as the next date once a session's date changed from `was`: the next game
 * night's day. The planner's booking stays when its day is that one, with its hour; when it was this
 * session's own and moves, its hour and note move with it.
 */
export function bookedFor(campaign: Pick<Campaign, 'booked'>, sessions: Session[], was: string, today = localDate()): DateOption | undefined {
  const { booked } = campaign
  const next = nextDated(sessions, today)
  if (!next) return booked && dayOf(booked) === was ? undefined : booked
  if (booked && dayOf(booked) === next.date) return booked
  if (booked && dayOf(booked) === was && !isDayOnly(booked)) {
    const at = `${next.date}${booked.at.slice(10)}`
    const utc = new Date(at)
    return { id: newId(), at, ...(isNaN(utc.getTime()) ? {} : { utc: utc.toISOString() }), ...(booked.note ? { note: booked.note } : {}) }
  }
  return { id: newId(), at: next.date }
}

/** Sets the day a session is played ('' for none), for the GM and for the players. Returns a way back. */
export async function setPlayDate(session: Pick<Session, 'id' | 'campaignId'>, date: string) {
  let was = ''
  let before: DateOption | undefined
  let after: DateOption | undefined
  await db.transaction('rw', db.sessions, db.campaigns, async () => {
    was = (await db.sessions.get(session.id))?.date ?? ''
    await db.sessions.update(session.id, { date })
    const campaign = await db.campaigns.get(session.campaignId)
    if (!campaign) return
    before = campaign.booked
    after = bookedFor(campaign, await db.sessions.where({ campaignId: session.campaignId }).toArray(), was)
    if (after !== before) await db.campaigns.update(campaign.id, { booked: after })
  })
  return () =>
    db.transaction('rw', db.sessions, db.campaigns, async () => {
      await db.sessions.update(session.id, { date: was })
      // Only the booking this made: one the GM has made since stays.
      const now = (await db.campaigns.get(session.campaignId))?.booked
      if (after !== before && now?.id === after?.id) await db.campaigns.update(session.campaignId, { booked: before })
    })
}

/** Whether players read this session's date, and if not, why: for the line under its box. */
export function datePlayersSee(session: Session, campaign: Pick<Campaign, 'booked' | 'visibility'>, today = localDate()): 'yes' | 'hidden' | 'sooner' | 'no' | undefined {
  if (!waiting(session, today)) return undefined
  if (campaign.visibility === 'gm') return 'hidden'
  const { booked } = campaign
  if (booked && dayOf(booked) === session.date) return 'yes'
  return booked && dayOf(booked) >= today && dayOf(booked) < session.date ? 'sooner' : 'no'
}

/**
 * A session with a day set by hand is over (marked played) or gone (deleted): players stop reading that
 * day as the next game, and read the next one's if it has a date. A date booked in the planner stays,
 * as it always has. Returns a way back.
 */
export async function dayIsOver(session: Pick<Session, 'campaignId' | 'date'>) {
  const campaign = await db.campaigns.get(session.campaignId)
  const booked = campaign?.booked
  if (!campaign || !booked || !isDayOnly(booked) || booked.at !== session.date) return undefined
  const after = bookedFor(campaign, await db.sessions.where({ campaignId: campaign.id }).toArray(), session.date)
  if (after === booked) return undefined
  await db.campaigns.update(campaign.id, { booked: after })
  return async () => {
    if ((await db.campaigns.get(campaign.id))?.booked?.id === after?.id) await db.campaigns.update(campaign.id, { booked })
  }
}

/** A deleted session is back: its day too, unless players read another by now. */
export async function dayIsBack(session: Pick<Session, 'id' | 'campaignId' | 'date'>) {
  const campaign = await db.campaigns.get(session.campaignId)
  if (!campaign || campaign.booked || !session.date) return
  const booked = bookedFor(campaign, await db.sessions.where({ campaignId: campaign.id }).toArray(), '')
  if (booked) await db.campaigns.update(campaign.id, { booked })
}
