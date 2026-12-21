/** The card opens by itself once, on a world just made from a kit (this device only). */
const openKey = (worldId: string) => `atlas.kitCard.${worldId}`
export const openKitCard = (worldId: string) => {
  try {
    localStorage.setItem(openKey(worldId), '1')
  } catch {
    // Storage blocked: the Desk's line still opens it.
  }
}
export const kitCardOpen = (worldId: string) => {
  try {
    return localStorage.getItem(openKey(worldId)) === '1'
  } catch {
    return false
  }
}
export const closeKitCard = (worldId: string) => {
  try {
    localStorage.removeItem(openKey(worldId))
  } catch {
    // nothing to forget
  }
}

