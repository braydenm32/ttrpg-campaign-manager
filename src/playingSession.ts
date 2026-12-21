import type { Session } from './db'
import { usePlayingNow } from './stage'
import { nextSessions, useCampaigns, useWorldSessions } from './threads'

/**
 * The session under way in this world (started, live or recording, and not wrapped up), if any: the
 * playing bar's, and search's roll note (src/answers/). A file of its own so search can ask without
 * pulling the bar, the dice roller and the clock's styles onto the first page.
 */
export function usePlayingSession(worldId: string): Session | undefined {
  const sessions = useWorldSessions(worldId)
  const campaigns = useCampaigns(worldId)
  const playing = usePlayingNow(worldId)
  const first = nextSessions(campaigns, sessions, playing)[0]
  return first?.underWay ? first.session : undefined
}
