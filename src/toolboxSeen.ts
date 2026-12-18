/**
 * Whether the GM has opened the Toolbox in a world, on this device (localStorage): Getting started's
 * last step (src/gettingStarted.tsx) ticks on it, and the Toolbox (src/pages/More.tsx) notes it.
 */
export const toolboxSeenKey = (worldId: string) => `gettingStarted.toolbox.${worldId}`

export function markToolboxSeen(worldId: string) {
  try {
    localStorage.setItem(toolboxSeenKey(worldId), '1')
  } catch {
    // Private window or storage blocked: the step stays unticked.
  }
}
