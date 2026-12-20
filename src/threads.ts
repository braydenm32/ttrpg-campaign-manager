import { nameIndex } from './links'
import { useLiveQuery } from 'dexie-react-hooks'
import { blankEntity, db, type Campaign, type Entity, type QuestStage, type Session } from './db'
import { stripSecrets } from './Markdown'
import { useViewMode } from './viewMode'
import { inHand, isPlayed, localDate } from './sessions'
import { previewedCampaigns, reachesPlayer } from './campaignRule'

/**
 * The look-ups questLinks needs, made once for each list of pages (SPEED-1): every page by its names
 * and by its id, and each quest's answer once worked out. A list of pages is a new array whenever a
 * page changes, so a changed page is always looked up afresh; a turn or a hit at the Lectern, which
 * changes no page, costs nothing that grows with the world.
 */
interface LinkIndex {
  byName: Map<string, Entity>
  byId: Map<string, Entity>
  /** A quest's links, with the GM's passages read (0) and without (1). */
  done: WeakMap<Entity, [Entity[]?, Entity[]?]>
}
const indexes = new WeakMap<Entity[], LinkIndex>()
function linkIndex(entities: Entity[]) {
  let index = indexes.get(entities)
  if (!index) {
    index = { byName: nameIndex(entities), byId: new Map(entities.map((e) => [e.id, e])), done: new WeakMap() }
    indexes.set(entities, index)
  }
  return index
}

/** The pages a quest involves: anything it [[links]] to, plus where it's located (or the quest it's part of). Don't change the list it gives back: it is shared. */
export function questLinks(thread: Entity, entities: Entity[], showSecrets: boolean) {
  const { byName, byId, done } = linkIndex(entities)
  const kept = done.get(thread) ?? []
  const had = kept[showSecrets ? 0 : 1]
  if (had) return had
  const text = `${thread.summary}\n${showSecrets ? thread.body : stripSecrets(thread.body)}`
  const found = new Map<string, Entity>()
  const parent = thread.parentId && byId.get(thread.parentId)
  if (parent) found.set(parent.id, parent)
  for (const m of text.matchAll(/\[\[([^\]|]+)/g)) {
    const e = byName.get(m[1].trim().toLowerCase())
    if (e && e.id !== thread.id) found.set(e.id, e)
  }
  const list = [...found.values()]
  kept[showSecrets ? 0 : 1] = list
  done.set(thread, kept)
  return list
}

/** Campaigns the viewer may see: a campaign the GM keeps hidden never shows in the player view. */
export function useCampaigns(worldId: string) {
  const { isGM, previewAs } = useViewMode()
  const playing = isGM ? undefined : previewAs?.characterIds
  const key = playing?.join(',') ?? ''
  return (
    useLiveQuery(
      async () => {
        // As one player: only the campaigns their characters play in, like the server (one with no character yet gets those players can see).
        const camps = await previewedCampaigns(worldId, playing)
        return db.campaigns
          .where({ worldId })
          .filter((c) => (isGM || c.visibility !== 'gm') && (!camps || camps.bare || reachesPlayer({ campaignId: c.id }, camps.withheld)))
          .toArray()
      },
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [worldId, isGM, key],
    ) ?? []
  )
}

/** Whether a session reaches the viewer: players get it once it's revealed, and never from a campaign the GM keeps hidden. */
export const canSeeSession = (s: Session, campaign: Pick<Campaign, 'visibility'> | null | undefined, isGM: boolean) =>
  isGM || (s.visibility === 'players' && !!campaign && campaign.visibility !== 'gm')

/** Sessions in the order they were played: by date (undated ones first), then by number. */
export const bySessionOrder = (a: Pick<Session, 'date' | 'number'>, b: Pick<Session, 'date' | 'number'>) => (a.date || '').localeCompare(b.date || '') || a.number - b.number

/** All sessions in a world the viewer may see, oldest first (none from a hidden campaign, for players). */
export function useWorldSessions(worldId: string) {
  const { isGM, previewAs } = useViewMode()
  const playing = isGM ? undefined : previewAs?.characterIds
  const key = playing?.join(',') ?? ''
  return (
    useLiveQuery(async () => {
      const campaigns = new Map((await db.campaigns.where({ worldId }).toArray()).map((c) => [c.id, c]))
      // As one player: a campaign's sessions only if one of their characters plays in it (like the server).
      const camps = await previewedCampaigns(worldId, playing)
      const list = await db.sessions
        .where({ worldId })
        .filter((s) => canSeeSession(s, campaigns.get(s.campaignId), isGM) && (!camps || reachesPlayer(s, camps.withheld)))
        .toArray()
      return list.sort(bySessionOrder)
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [worldId, isGM, key]) ?? []
  )
}

/** Whether a session is under way: live or recording now (`playing`), or started and not yet marked played. */
const underWay = (s: Session, playing: Set<string>, today: string) => (playing.has(s.id) && !s.playedAt) || (!!s.startedAt && !isPlayed(s, today))

/**
 * Whether a campaign is being run: Planning or Active. A Paused or Finished one leaves the Desk,
 * the Session area, "Needs you" and the players' "next session" (it still opens from All sessions).
 */
export const isRunning = (c: Pick<Campaign, 'status'>) => c.status !== 'finished' && c.status !== 'paused'

/**
 * The campaigns the Desk and the Session area show: the running ones, and a Paused or Finished one
 * for as long as one of its sessions is under way (a session being played must never drop out of
 * sight; it leaves once it's marked played).
 */
export function campaignsOnDesk(campaigns: Campaign[], sessions: Session[], playing: Iterable<string> = []) {
  const today = localDate()
  const live = new Set(playing)
  return campaigns.filter((c) => isRunning(c) || sessions.some((s) => s.campaignId === c.id && underWay(s, live, today)))
}

/**
 * The coming session, the one in hand, of each campaign on the Desk (see campaignsOnDesk): the one
 * being played, else the first one with a date that hasn't been played (booked ahead, or overdue),
 * else the first one not played yet, else its newest. Sessions being played
 * come first, then the soonest. `playing` is the sessions live to players or recording right now.
 * The Desk, the Session area and "Mark as played" all go by this, so they move on together.
 */
export function nextSessions(campaigns: Campaign[], sessions: Session[], playing: Iterable<string> = []) {
  const today = localDate()
  const live = new Set(playing)
  return campaignsOnDesk(campaigns, sessions, live)
    .flatMap((c) => {
      const own = sessions.filter((s) => s.campaignId === c.id).sort((a, b) => a.number - b.number)
      const next = latestUnderWay(own.filter((s) => underWay(s, live, today)), live) ?? inHand(own, today) ?? own.at(-1)
      return next ? [{ campaign: c, session: next, underWay: underWay(next, live, today) }] : []
    })
    // Then by date; on a tie (no dates, say) an Active campaign before one still in Planning.
    .sort(
      (a, b) =>
        Number(b.underWay) - Number(a.underWay) ||
        (a.session.date || '9999').localeCompare(b.session.date || '9999') ||
        Number(b.campaign.status === 'active') - Number(a.campaign.status === 'active'),
    )
}

/**
 * Of several sessions under way (an older one never marked played), the one being played tonight:
 * the one live to players or recording, else the one started last.
 */
export function latestUnderWay<S extends Pick<Session, 'id' | 'startedAt' | 'number'>>(list: S[], playing: Set<string> = new Set()) {
  return [...list].sort((a, b) => Number(playing.has(b.id)) - Number(playing.has(a.id)) || (b.startedAt ?? 0) - (a.startedAt ?? 0) || b.number - a.number)[0]
}

/** The session most recently played (or the newest one, if none has been played yet). */
export function latestSession(sessions: Session[]) {
  const sorted = [...sessions].sort(bySessionOrder)
  return sorted.filter((s) => isPlayed(s)).at(-1) ?? sorted.at(-1)
}

/**
 * The session in hand, for "raised in" and "tied off in": the one being played, else the one most
 * recently played, or before any has been played, the coming one (the same one the Desk offers).
 */
export function sessionInHand(campaigns: Campaign[], sessions: Session[], playing: Iterable<string> = []) {
  const first = nextSessions(campaigns, sessions, playing)[0]
  if (first?.underWay) return first.session
  return [...sessions].sort(bySessionOrder).filter((s) => isPlayed(s)).at(-1) ?? first?.session ?? latestSession(sessions)
}

/**
 * How many sessions have been played since the quest was last touched. A quest raised in one
 * campaign only counts that campaign's sessions, so a second group's games don't make it go cold.
 */
export function sessionsSinceTouched(thread: Entity, sessions: Session[]) {
  const touched = localDate(thread.updatedAt)
  const today = localDate()
  const campaignId = thread.raisedIn ? sessions.find((s) => s.id === thread.raisedIn)?.campaignId : undefined
  return sessions.filter((s) => s.date && s.date > touched && s.date <= today && (!campaignId || s.campaignId === campaignId)).length
}

/** Open quests untouched for this many sessions get a "going cold" warning. */
export const COLD_AFTER = 3

/** A new quest, a hook to start with, raised in the session given (the one in hand, usually), of the campaign given (none: the shared world's). */
export function newQuest(worldId: string, name: string, raisedIn?: string, campaignId?: string): Entity {
  return { ...blankEntity(worldId, 'quest', name), raisedIn, ...(campaignId ? { campaignId } : {}) }
}

export const URGENCY = {
  high: { label: 'Pressing', icon: '🔥' },
  normal: { label: 'Normal', icon: '⏳' },
  low: { label: 'Slow burn', icon: '🕯️' },
} as const

/**
 * Moves a quest to another stage. Ending it (done, failed or dropped) records the session it ended
 * in, when one is given; taking it back up clears that.
 */
export function setStage(quest: Entity, stage: QuestStage, sessionId?: string) {
  const ends = stage === 'done' || stage === 'failed' || stage === 'dropped'
  return db.entities.update(quest.id, {
    questStatus: stage,
    tiedOffIn: ends ? (sessionId ?? quest.tiedOffIn) : undefined,
    updatedAt: Date.now(),
  })
}
