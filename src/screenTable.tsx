import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef } from 'react'
import { TimerList, timeLeft, TurnOrder, useNow } from './atTheTable'
import { linkAsPlayer, localIdOf, tableStateFor, useLiveSession, useSharedRolls, useTable, type TableRoll, type TableState } from './cloud/table'
import { db, type Entity, type World } from './db'
import { conditionsFor } from './sheetSetup'
import { systemOf } from './gameSystem'
import { fightTokens } from './mapTokens.ts'
import './liveMap.css'
import { claimedCharacters } from './cloud/players'

/**
 * What the table screen (the TV, or a player's own table screen) knows of the game: the session
 * and scene for its title, the turn order and timers, and the rolls the table shares. Exactly what
 * players' phones get, never more. On the GM's own device it's read from the session being run on
 * the Lectern through the same filter that feeds players' phones (tableStateFor: a fighter made
 * from a page players can't see is "Enemy 2", timers hidden with the eye stay hidden, nothing of a
 * fight until it starts, a GM-only session is just "Session 12"), and needs no cloud. On a joined
 * player's device it's what the GM's app sends while the session is live.
 */

const NO_ONE = new Set<string>()
/** A timer that ran out stays up this long ("Time's up"), then leaves the screen. */
const DONE_FOR = 60_000

export interface ScreenInfo {
  session?: TableState['session']
  scene?: TableState['scene']
  /** The campaign's name, when players may see it. */
  campaign?: string
  combat?: TableState['combat']
  timers?: TableState['timers']
  /** How the journey is going, when the GM shows it. */
  journey?: TableState['journey']
  /** Who's speaking, as players may know them. */
  speaker?: TableState['speaker']
  /** Rolls the whole table sees, newest first. */
  rolls: TableRoll[]
}

/**
 * The session this device's table screen follows: the one the GM is running live, as players'
 * phones get it, when there is one; else one started and not marked played with a fight or timers
 * up, the one started last; else the last one started and not played (for the title alone).
 */
export function useOwnTable(world: World) {
  const liveId = useLiveSession(world.id)
  return useLiveQuery(async () => {
    if (world.shared) return null
    const open = (await db.sessions.where({ worldId: world.id }).toArray())
      .filter((s) => !s.playedAt && !!s.lectern)
      .sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0) || b.number - a.number)
    // Only a session that has started: a fight carried on to the next session (marked played with
    // the fight still going) waits for that night, and the TV goes back to its title card meanwhile.
    const busy = open.filter((s) => !!s.startedAt && ((!!s.lectern!.combat?.activeId && !!s.lectern!.combat.combatants?.some((c) => !c.defeated)) || !!s.lectern!.timers?.some((t) => !t.hidden)))
    const live = liveId ? await db.sessions.get(liveId) : undefined
    const session = live && live.worldId === world.id && !live.playedAt && live.lectern ? live : (busy[0] ?? open.find((s) => !!s.startedAt))
    if (!session) return null
    const ids = (session.lectern!.combat?.combatants ?? []).flatMap((c) => (c.entityId ? [c.entityId] : []))
    if (session.lectern!.sceneId) ids.push(session.lectern!.sceneId)
    if (session.lectern!.journey?.toId) ids.push(session.lectern!.journey.toId)
    if (session.lectern!.speaking) ids.push(session.lectern!.speaking.entityId)
    const pages = new Map((await db.entities.bulkGet(ids)).filter((e): e is Entity => !!e).map((e) => [e.id, e]))
    const campaign = await db.campaigns.get(session.campaignId)
    const state = tableStateFor(session, pages, [], [], campaign, { conditions: conditionsFor(world, systemOf(world, campaign)), tokens: await fightTokens(session), claimed: claimedCharacters(world.id), system: systemOf(world, campaign) })
    if (!state) return null
    return { ...state, campaign: state.session.campaignId && campaign ? campaign.name : undefined }
  }, [world.id, !!world.shared, liveId, (world.gmScreen?.conditions ?? []).join('|'), world.system])
}

/** What goes on this device's table screen: from its own world, or (a joined world) from the GM's app. */
export function useScreenInfo(world: World): ScreenInfo {
  const cloudId = world.shared?.memberOf
  useEffect(() => (cloudId ? linkAsPlayer(cloudId) : undefined), [cloudId])
  const { table } = useTable(cloudId)
  const own = useOwnTable(world)
  const rolls = useSharedRolls(world.id, cloudId ?? (world.cloud?.enabled ? world.id : undefined), !cloudId)
  const from = cloudId ? table : own
  // A joined world's campaign is in this device's copy, under its local id.
  const campaignId = cloudId && table?.session.campaignId ? localIdOf(cloudId, table.session.campaignId) : ''
  const joinedCampaign = useLiveQuery(() => (campaignId ? db.campaigns.get(campaignId) : undefined), [campaignId])
  // Counted every second only while a timer could leave the screen.
  const timers = from?.timers ?? []
  const now = useNow(1000, timers.length > 0)
  const running = timers.filter((t) => timeLeft(t, now) > 0 || (t.endsAt !== undefined && now - t.endsAt < DONE_FOR))
  return {
    session: from?.session,
    scene: from?.scene,
    campaign: cloudId ? joinedCampaign?.name : (own?.campaign ?? undefined),
    combat: from?.combat,
    timers: running.length ? running : undefined,
    journey: from?.journey,
    speaker: from?.speaker,
    rolls,
  }
}

/** The turn order, with whoever's turn it is kept in view. */
export function ScreenTurns({ combat }: { combat: NonNullable<ScreenInfo['combat']> }) {
  const box = useRef<HTMLDivElement>(null)
  const turn = combat.turnId
  // In a long fight, whoever's turn it is stays in view.
  useEffect(() => {
    box.current?.querySelector('.turn-order li.active')?.scrollIntoView({ block: 'nearest' })
  }, [turn])
  return (
    <div className="screen-turns" ref={box}>
      <h2>
        Turn order <span>Round {combat.round}</span>
      </h2>
      <TurnOrder combat={combat} mine={NO_ONE} />
    </div>
  )
}

/** The last few rolls the table shares, newest first. */
export function ScreenRolls({ rolls, max = 4 }: { rolls: TableRoll[]; max?: number }) {
  if (!rolls.length) return null
  return (
    <div className="screen-rolls">
      <h2>Dice</h2>
      <ul>
        {rolls.slice(0, max).map((r) => (
          <li key={r.id} className={r.crit ? `crit-${r.crit}` : ''}>
            <span className="screen-roll-who">{r.who}</span>
            <b>{r.total}</b>
            <span className="screen-roll-what">{r.typed ? 'real dice' : (r.outcome ?? r.expr)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * The panel on the table screen when it lays itself out: timers on top, the turn order and the
 * table's dice (if switched on) under them, and nothing at all when there's none of those.
 * `alone` when nothing else is on the screen (it takes the middle).
 */
export function ScreenTable({ info, alone, turns = true, timers = true, dice }: { info: ScreenInfo; alone?: boolean; turns?: boolean; timers?: boolean; dice?: boolean }) {
  const t = timers && info.timers
  const c = turns && info.combat
  const d = dice && info.rolls.length > 0
  if (!t && !c && !d) return null
  return (
    <aside className={`screen-table ${alone ? 'alone' : ''}`} aria-label="At the table">
      {t && <TimerList timers={info.timers!} />}
      {c && <ScreenTurns combat={info.combat!} />}
      {d && <ScreenRolls rolls={info.rolls} max={c ? 3 : 5} />}
    </aside>
  )
}
