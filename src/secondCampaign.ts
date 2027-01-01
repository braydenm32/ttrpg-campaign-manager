import { db, type Campaign } from './db'
import { askFirst } from './review'

/**
 * Showing a campaign to players (the owner's answer to digest 1's question 4, part 3). The world's first
 * is shown at once, as always. A second splits the world by campaign (src/campaignRule.ts): each player then
 * gets only the campaign their own character plays in, and one with no character in either loses what they
 * could read, so that is asked first, whichever button it came from.
 *
 * In a file of its own, apart from src/campaignReveal.tsx: with the two together, the builder cut the table
 * screen's styles out into a file that loads before src/index.css (tests/style-order.spec.ts).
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
