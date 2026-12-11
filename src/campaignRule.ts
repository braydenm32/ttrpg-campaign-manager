import { db, type Campaign, type Entity } from './db'

/**
 * Which campaign's pages reach a player (the sums behind src/campaignPages.tsx, kept apart so the
 * page lists in src/hooks.ts can use them). The server does the same in `player_view`
 * (`20261216000000_campaign_pages.sql`); change the two together.
 */

/**
 * The campaigns held back from a player whose characters are `characters`, of the world's campaigns
 * (every one, hidden or not): a campaign the GM keeps hidden unless one of the characters is in it, and,
 * with two or more campaigns players can see, each one none of the characters is in, unless one of them
 * plays in any (no campaign, or one that is gone). A player with no character is held back from every
 * campaign then.
 */
export function withheldCampaigns(campaigns: Pick<Campaign, 'id' | 'visibility'>[], characters: Pick<Entity, 'campaignId'>[]): Set<string> {
  const ids = new Set(campaigns.map((c) => c.id))
  const mine = new Set(characters.map((c) => c.campaignId ?? ''))
  const split = campaigns.filter((c) => c.visibility !== 'gm').length >= 2 && ![...mine].some((id) => !ids.has(id))
  return new Set(campaigns.filter((c) => !mine.has(c.id) && (c.visibility === 'gm' || split)).map((c) => c.id))
}

/**
 * Whether a page (or a session, or a campaign: give its `campaignId`) reaches a player held back from
 * `withheld`. Player characters always do, so a player can still find and claim theirs, and so does a
 * page the GM showed to that player by name (`shownToThem`).
 */
export const reachesPlayer = (e: { type?: string; campaignId?: string }, withheld: ReadonlySet<string>, shownToThem = false) =>
  e.type === 'pc' || shownToThem || !withheld.has(e.campaignId ?? '')

/**
 * Whether a page is in the campaign the GM narrowed to (none named: every page is). A page of no
 * campaign, or of one that is gone (`campaignIds` are the world's), is the shared world's and always is.
 */
export const inCampaign = (e: Pick<Entity, 'campaignId'>, campaignId: string | undefined, campaignIds?: ReadonlySet<string>) =>
  !campaignId || !e.campaignId || e.campaignId === campaignId || (!!campaignIds && !campaignIds.has(e.campaignId))

/**
 * For the GM's view as one player (`PreviewAs.characterIds`): the campaigns held back from that player,
 * read inside a live query so it follows changes, and whether they have no character yet (they then get
 * the campaigns players can see by name only, as the server sends them). Undefined when no one player is
 * being previewed (every player's view leaves nothing out).
 */
export async function previewedCampaigns(worldId: string, characterIds: string[] | undefined) {
  if (!characterIds) return undefined
  const campaigns = await db.campaigns.where({ worldId }).toArray()
  const characters = (await db.entities.bulkGet(characterIds)).filter((e): e is Entity => !!e && e.worldId === worldId)
  const withheld = withheldCampaigns(campaigns, characters)
  return { withheld, bare: withheld.size > 0 && characters.length === 0 }
}
