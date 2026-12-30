import { useLiveQuery } from 'dexie-react-hooks'
import { useWords } from './building'
import { db, isStoryPage, type Campaign, type Entity } from './db'
import { askFirst } from './review'

/**
 * Showing a campaign to players (the owner's answer to digest 1's question 4, part 3). The world's first
 * is shown at once, as always. A second splits the world by campaign (src/campaignRule.ts): each player then
 * gets only the campaign their own character plays in, and one with no character in either loses what they
 * could read, so that is asked first, whichever button it came from.
 */
export async function sureToShowCampaign(c: Pick<Campaign, 'id' | 'worldId' | 'name'>) {
  const others = (await db.campaigns.where({ worldId: c.worldId }).toArray()).filter((x) => x.id !== c.id && x.visibility !== 'gm')
  if (!others.length) return true
  const seen = await db.entities.where({ worldId: c.worldId }).filter((e) => e.visibility === 'players' && e.campaignId === c.id && !e.template && e.type !== 'pc').count()
  const sessions = await db.sessions.where({ campaignId: c.id }).filter((s) => s.visibility === 'players').count()
  const names = others.map((x) => `“${x.name}”`)
  const listed = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  return (
    (await askFirst({
      title: `Let players see “${c.name}” too?`,
      note: `Players already see ${listed}. With two campaigns shown, each player gets only the pages and sessions of the campaign their own character plays in, and a player with no character in any gets only what belongs to no campaign.`,
      see: [
        `its name and description${sessions || seen ? ', for the players whose characters are in it' : ''}`,
        ...(sessions ? [`${sessions === 1 ? 'the 1 session' : `the ${sessions} sessions`} of it you’ve revealed`] : []),
        ...(seen ? [`${seen === 1 ? 'the 1 page' : `the ${seen} pages`} of it you’ve revealed`] : []),
      ],
      kept: [`the pages and sessions of ${listed}, from players whose characters are only in “${c.name}”`],
      confirm: 'Let players see it',
      cancel: 'Keep it GM only',
    })) === 'ok'
  )
}

/**
 * What a page of a campaign still GM only does once it is revealed (the owner's answer to digest 3's
 * question 2, option b, LEAKS-1): joined players are held back from it, but the public wiki link and the
 * world saved as one web page show it all the same. A line for the review, or nothing.
 */
export async function hiddenCampaignLine(list: Pick<Entity, 'worldId' | 'campaignId' | 'type' | 'name'>[]) {
  const of = list.filter((e) => e.campaignId && e.type !== 'pc')
  if (!of.length) return undefined
  const hidden = (await db.campaigns.where({ worldId: of[0].worldId }).toArray()).filter((c) => c.visibility === 'gm' && of.some((e) => e.campaignId === c.id))
  if (!hidden.length) return undefined
  const pages = of.filter((e) => hidden.some((c) => c.id === e.campaignId))
  const it = pages.length === 1 ? (list.length === 1 ? 'This page' : `“${pages[0].name}”`) : `${pages.length} of these pages`
  const one = pages.length === 1
  return `${it} ${one ? 'belongs' : 'belong'} to ${hidden.map((c) => `“${c.name}”`).join(', ')}, which is still GM only. A player gets ${one ? 'it' : 'them'} only with a character in it, but anyone who opens the public wiki link, or the world saved as one web page, can read ${one ? 'it' : 'them'} right away.`
}

/**
 * Beside the public wiki link, and the world as one web page (LEAKS-1): the pages they show of a campaign
 * still GM only, by name. Nothing when there are none.
 */
export function HiddenCampaignShown({ worldId, where }: { worldId: string; where: string }) {
  const { building } = useWords()
  const now = useLiveQuery(async () => {
    const hidden = (await db.campaigns.where({ worldId }).toArray()).filter((c) => c.visibility === 'gm')
    const ids = new Set(hidden.map((c) => c.id))
    const pages = hidden.length ? await db.entities.where({ worldId }).filter((e) => e.visibility === 'players' && !e.template && !isStoryPage(e) && ids.has(e.campaignId ?? '')).toArray() : []
    return { hidden: hidden.filter((c) => pages.some((e) => e.campaignId === c.id)), pages }
  }, [worldId])
  if (building || !now?.pages.length) return null
  const { hidden, pages } = now
  const names = pages.map((e) => `“${e.name}”`).sort((a, b) => a.localeCompare(b))
  const some = names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ')
  return (
    <p className="notice small hidden-campaign-shown">
      {hidden.map((c) => `“${c.name}”`).join(', ')} {hidden.length === 1 ? 'is' : 'are'} still GM only, but {where} shows the {pages.length === 1 ? 'page' : `${pages.length} pages`} of {hidden.length === 1 ? 'it' : 'them'} you’ve revealed: {some}. Make {pages.length === 1 ? 'it' : 'one'} GM only to keep it back.
    </p>
  )
}
