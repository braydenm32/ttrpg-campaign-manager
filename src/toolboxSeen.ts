/**
 * Whether the GM has opened the Toolbox in a world, on this device (localStorage): Getting started's
 * last step (src/gettingStarted.tsx) ticks on it, and the Toolbox (src/pages/More.tsx) notes it.
 */
export const toolboxSeenKey = (worldId: string) => `gettingStarted.toolbox.${worldId}`

/** Set once Getting started has looked at a world with the Toolbox step in it (see there). */
export const toolboxLookedKey = (worldId: string) => `gettingStarted.toolboxLooked.${worldId}`

export function markToolboxSeen(worldId: string) {
  try {
    localStorage.setItem(toolboxSeenKey(worldId), '1')
  } catch {
    // Private window or storage blocked: the step stays unticked.
  }
}
