import { useLocation } from 'react-router-dom'
import { useGuardedNavigate } from './ai/leave'
import { useBuilding } from './building'
import { db, type World } from './db'
import { worldPath } from './paths'
import { canSeeSession } from './threads'
import { useViewMode } from './viewMode'

/** Screens only the GM has, by the first part of their address after the world's. */
const GM_SCREENS = ['settings', 'assets', 'generators', 'archivist', 'boards', 'sounds', 'packs', 'questions', 'session', 'chronicle']
/** Screens the people at the table have and readers of a wiki don't. */
const TABLE_SCREENS = ['clocks', 'safety', 'loot', 'quests', 'threads', 'c', 's']

/**
 * The Player side of “Viewing as” (A reader, in a world with no game). Pressed on a screen players don't
 * have (the Lectern, World settings, a session they can't see yet), it opens on their front page, the
 * Common Room or the wiki, instead of on a dead end (JOURNEYS-19). A page or a map they can't see stays
 * where it is: “This page isn't here” is the answer to what they see there.
 */
export function usePlayerSwitch(world: World | null | undefined) {
  const { setMode } = useViewMode()
  const { pathname } = useLocation()
  const navigate = useGuardedNavigate()
  const building = useBuilding(world)
  return async () => {
    const parts = pathname.replace(/^\/w\/[^/]+\/?/, '').split('/').filter(Boolean)
    if (world && !(await playersHave(parts, building))) navigate(worldPath(world.id))
    setMode('player')
  }
}

async function playersHave(parts: string[], building: boolean) {
  const [screen, id, inside] = parts
  if (GM_SCREENS.includes(screen) || (building && TABLE_SCREENS.includes(screen))) return false
  if (screen === 'maps' && inside === 'draw') return false
  if (screen === 's' && id) {
    if (inside) return false
    const s = await db.sessions.get(id)
    return !!s && canSeeSession(s, await db.campaigns.get(s.campaignId), false)
  }
  if (screen === 'c' && id) return (await db.campaigns.get(id))?.visibility !== 'gm'
  return true
}
