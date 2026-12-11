import { useSyncExternalStore } from 'react'
import type { Campaign, Entity } from './db'
import { inCampaign } from './campaignRule'
import { Help } from './help'
import { useCampaigns } from './threads'
import { useViewMode } from './viewMode'

/**
 * Pages of one campaign (December 2026). In a world with more than one campaign, any page can belong
 * to one (`Entity.campaignId`); a page that belongs to none is the shared world, for every table.
 *
 * Two things follow from it:
 * - The GM can narrow the lists, the Desk and search to one campaign (a choice of this device,
 *   `useCampaignFilter`): that campaign's pages and the shared ones.
 * - Players get a campaign's pages and sessions only when one of their characters plays in it. The
 *   server decides (`player_view`, `20261216000000_campaign_pages.sql`); `reachesPlayer` (src/campaignRule.ts)
 *   is the same sum for the GM's view as a player. Change the two together.
 *
 * In a world with one campaign nothing changes, and a page that names a campaign no longer there
 * counts as the shared world's.
 */

const key = (worldId: string) => `atlas.campaignFilter.${worldId}`
const listeners = new Set<() => void>()
const read = (worldId: string) => {
  try {
    return localStorage.getItem(key(worldId)) ?? ''
  } catch {
    return ''
  }
}
const memory = new Map<string, string>()

function setFilter(worldId: string, id: string) {
  memory.set(worldId, id)
  try {
    if (id) localStorage.setItem(key(worldId), id)
    else localStorage.removeItem(key(worldId))
  } catch {
    // Private window or storage blocked: it lasts until the page closes.
  }
  listeners.forEach((l) => l())
}

/**
 * The campaign the GM narrowed this world's lists, Desk and search to, on this device, or undefined
 * for all of them. Only the GM's own view narrows, only with two or more campaigns, and a choice of a
 * campaign since deleted is forgotten.
 */
export function useCampaignFilter(worldId: string) {
  const { isGM } = useViewMode()
  const campaigns = useCampaigns(worldId)
  const stored = useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => memory.get(worldId) ?? read(worldId),
  )
  const campaignId = isGM && campaigns.length > 1 && campaigns.some((c) => c.id === stored) ? stored : undefined
  return {
    campaigns,
    campaignId,
    /** Shown only to the GM of a world with two or more campaigns. */
    offered: isGM && campaigns.length > 1,
    set: (id: string) => setFilter(worldId, id),
    /** The pages of the campaign narrowed to, and the shared world's. */
    pick: <T extends Pick<Entity, 'campaignId'>>(list: T[]) => {
      if (!campaignId) return list
      const ids = new Set(campaigns.map((c) => c.id))
      return list.filter((e) => inCampaign(e, campaignId, ids))
    },
  }
}

/** The "Campaign" box over a list, the Desk or search: all campaigns, or one. Nothing in a world with one. */
export function CampaignFilter({ worldId, help = true }: { worldId: string; help?: boolean }) {
  const f = useCampaignFilter(worldId)
  if (!f.offered) return null
  return (
    <label className="campaign-filter small">
      <span>
        Campaign {help && <Help topic="campaignFilter" />}
      </span>
      <select value={f.campaignId ?? ''} onChange={(e) => f.set(e.target.value)} aria-label="Show the pages of">
        <option value="">All campaigns</option>
        {f.campaigns.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  )
}

/** In a page's editor: which campaign the page belongs to (players characters say "Plays in"). */
export function CampaignOfPage({
  page,
  campaigns,
  onChange,
}: {
  page: Pick<Entity, 'type' | 'campaignId'>
  campaigns: Campaign[]
  onChange: (id: string | undefined) => void
}) {
  if (campaigns.length < 2) return null
  const pc = page.type === 'pc'
  return (
    <label>
      <span>
        {pc ? 'Plays in' : 'Campaign'} <Help topic={pc ? 'partyCampaign' : 'pageCampaign'} />
      </span>
      <select value={page.campaignId ?? ''} onChange={(ev) => onChange(ev.target.value || undefined)}>
        <option value="">{pc ? 'Any campaign' : 'Every campaign (the shared world)'}</option>
        {campaigns.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
        {page.campaignId && !campaigns.some((c) => c.id === page.campaignId) && <option value={page.campaignId}>A campaign that’s gone</option>}
      </select>
    </label>
  )
}

export { inCampaign }
