import { db, type WorldMap } from './db'
import { hasSecrets } from './mapDrawing'
import { picturesOver, pictureWords } from './pictureLayerList'
import { pinsWithMap } from './pinsWithMap'
import type { Review } from './review'

/**
 * The first night's moments (the owner's answer 12b, JOURNEYS-1): where a new GM would expect players
 * to see something that is still GM only, the app says so plainly and offers the reveal there.
 */

/**
 * "Show this map (live)" on a map that is GM only: players would get its picture under a made-up
 * name and nothing on it. The review offers to reveal the map first ('ok'), or to show the picture
 * alone ('picture'); null is Cancel. Pins of pages players already read may go out with it (7.2a).
 */
export async function askMapFirst(ask: (r: Review) => Promise<string | null>, map: WorldMap) {
  const more = await pinsWithMap(map.id)
  const pins = await db.pins.where({ mapId: map.id }).toArray()
  const shown = pins.filter((p) => p.visibility === 'players' && !p.token && !p.picture).length
  const tokens = pins.filter((p) => p.visibility === 'players' && p.token).length
  const layers = pictureWords(map, picturesOver(await db.worlds.get(map.worldId), map.id), !!map.drawing && hasSecrets(map.drawing), 'GM only')
  const how = await ask({
    title: `“${map.name}” is GM only`,
    note: 'Players don’t see this map yet. Shown as it is, they get its picture under another name, with no pins and no tokens on it. Reveal it to show it whole.',
    see: [
      layers?.see ?? (map.fog?.on ? 'The picture, under the fog: only what you’ve uncovered' : map.playerImageId ? 'The picture, without the pieces you marked GM only' : 'The whole picture'),
      'its name',
      `${shown} revealed ${shown === 1 ? 'pin' : 'pins'} and ${tokens} ${tokens === 1 ? 'token' : 'tokens'} players can see${map.fog?.on ? ' (where you’ve uncovered)' : ''}`,
    ],
    kept: layers?.kept,
    more: more?.node,
    confirm: 'Reveal the map and show it',
    others: [{ label: 'Show the picture only', value: 'picture' }],
  })
  return { how, pins: more }
}
