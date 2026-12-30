import { Link, useLocation } from 'react-router-dom'
import { ArrowRight } from '@phosphor-icons/react'
import { useMe } from '../atTheTable'
import { gmIdOf, useTable, type TableState } from '../cloud/table'
import type { Campaign, Entity, World } from '../db'
import { Ico } from '../icons'
import { worldPath } from '../paths'
import { useCampaigns } from '../threads'
import { NewsBanner } from './News'

/**
 * For a player, on every screen: is their game being played right now, and the bar that says so
 * (LIVE-14). Everything here is worked out from what the Common Room already hears; nothing is sent.
 */

/**
 * The live table when it is this player's own group's. In a world with several groups another campaign's
 * session isn't theirs to see as “playing now”. (One in a campaign the GM keeps hidden comes with no
 * campaign: it is for the players whose campaign they can't see.)
 */
export function oursTable(table: TableState | null, mine: Pick<Entity, 'campaignId'>[], campaigns: Pick<Campaign, 'id'>[]): TableState | null {
  if (!table) return null
  const ours = (campaignId?: string) =>
    !campaignId || (table.session.campaignId ? gmIdOf(campaignId) === table.session.campaignId : !campaigns.some((k) => k.id === campaignId))
  return !mine.length || mine.some((c) => ours(c.campaignId)) ? table : null
}

/** The same for a player's own device, from anywhere in the app. */
export function useLiveNow(world: World): TableState | null {
  const { table } = useTable(world.shared?.memberOf)
  const { characters } = useMe(world)
  const campaigns = useCampaigns(world.id)
  return oursTable(table, characters, campaigns)
}

/** Whether an address is the Common Room's Now tab: the table itself. */
export function onNowTab(worldId: string, pathname: string, search: string) {
  if (pathname.replace(/\/$/, '') !== worldPath(worldId)) return false
  const tab = new URLSearchParams(search).get('tab')
  return !tab || !['me', 'party', 'journal', 'leads', 'notes'].includes(tab)
}

/** “Session 2 is being played. Go to the table”: on every screen but the table itself. */
export function LiveBar({ world }: { world: World }) {
  const table = useLiveNow(world)
  const { pathname, search } = useLocation()
  if (!table || onNowTab(world.id, pathname, search)) return null
  return (
    <div className="live-now-bar" role="status">
      <span>
        <span className="live-dot" /> Session {table.session.number} is being played.
      </span>
      <Link to={worldPath(world.id)}>
        Go to the table <Ico as={ArrowRight} />
      </Link>
    </div>
  )
}

/** What's new, along the top of every screen; on Now during a game it waits under the table (NowTab), so “Playing now” comes first (LIVE-15). */
export function NewsOnTop({ world }: { world: World }) {
  const live = !!useLiveNow(world)
  const { pathname, search } = useLocation()
  return live && onNowTab(world.id, pathname, search) ? null : <NewsBanner world={world} />
}
