import type { WorldMap } from '../db'
import { ensurePackArt } from '../packs/art'
import { loadMapFonts, playersCopy, renderClassicOnce } from './classic'

/**
 * A drawn map's picture without its secrets, drawn afresh from the drawing (src/pictureLayers.ts lays the
 * GM's shown pictures over it). Undefined when something it needs isn't on this device: never half a picture.
 */
export async function playersArt(map: Pick<WorldMap, 'drawing' | 'width' | 'height'>): Promise<HTMLCanvasElement | undefined> {
  if (!map.drawing) return undefined
  await loadMapFonts()
  if ((await ensurePackArt(map.drawing)).length) return undefined
  return renderClassicOnce(playersCopy(map.drawing, map.width, map.height), map.width, map.height, 1)
}
