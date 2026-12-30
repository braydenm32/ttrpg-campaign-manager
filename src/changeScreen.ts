import { db, type GmScreen } from './db'

/**
 * Changes what the GM keeps to themselves in a world (`World.gmScreen`), starting from what is saved
 * now, in one write. Never build it from the world a screen was drawn with: gmScreen holds many
 * features' notes, so an older copy put back whole takes away what another of them has just saved.
 */
export function changeScreen(worldId: string, fn: (g: GmScreen) => void) {
  return db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const g: GmScreen = { pages: [], rolls: [], ...w.gmScreen }
      fn(g)
      w.gmScreen = g
      w.updatedAt = Date.now()
    })
}
