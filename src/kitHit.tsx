import { MapHitBox } from './fighters'
import type { Combatant, Entity } from './db'
import type { Edit } from './playing'
import { gameOf, thresholdsOf } from './sheetSetup'

/**
 * Damage and healing for one fighter in the Table kit (src/playingBar.tsx): the same box, note and Undo as a
 * token's card on the map, and the kit's only way to change hit points. Fetched when a fighter is opened, so the fight's code stays off the first page.
 */
export default function KitHit({ c, edit, system, page }: { c: Combatant; edit: Edit; system: string; page: Entity | undefined }) {
  return <MapHitBox c={c} edit={edit} thresholds={gameOf(system) === 'daggerheart' ? thresholdsOf(page) : undefined} />
}
