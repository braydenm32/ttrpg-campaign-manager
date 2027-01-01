import { useBuilding, useNoCampaign } from './building'
import { Empty } from './components'
import { useWorld } from './hooks'

/**
 * What stands in place of a GM's tool outside the GM's own view (`what`: “The Lectern is”, “Files are”).
 * The world's owner previewing as a player is told the way back; a player or a wiki reader has no GM
 * view to switch to (PLAYERS-17, LIVE-10), so they are only told it isn’t theirs; someone who joined with an
 * invite always has a GM, even before a campaign is shared. In a file of its own:
 * inside NothingHere.tsx it changed how the builder orders the first page's styles (tests/style-order.spec.ts).
 */
export function NotForPlayers({ what }: { what: string }) {
  const { world } = useWorld()
  const building = useBuilding(world)
  const noGame = useNoCampaign() || !!world?.hideGame
  const many = what.endsWith(' are')
  if (world?.shared) return <Empty>{`${what} ${many ? 'tools' : 'a tool'} for ${noGame && !world.shared.memberOf ? 'whoever keeps this world' : 'the GM'}, so there’s nothing here for you.`}</Empty>
  if (building) return <Empty>{`${what} yours alone, never your readers’. Go back to your view to use ${many ? 'them' : 'it'}.`}</Empty>
  return <Empty>{`${what} a GM tool. Switch back to the GM view to use ${many ? 'them' : 'it'}.`}</Empty>
}
