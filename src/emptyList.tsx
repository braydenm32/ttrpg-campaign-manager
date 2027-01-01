import { Empty } from './components'
import { typeLabel, type EntityType, type World } from './db'
import { NewPageButton } from './NewPage'
import { ImportSheetButton } from './sheets/ImportSheetButton'

/**
 * What an empty list of pages says (FIRSTRUN-11): one line on what the kind is for, in the list's
 * own words (a worldbuilding world's NPCs are People), and the first one to make, inside the box.
 * The one piece every kind's list uses (src/pages/EntityList.tsx); a reader gets the plain line.
 */
const WHAT: Partial<Record<EntityType, { game: string; building?: string }>> = {
  npc: { game: 'Anyone the party may meet: friends, rivals, villains, the innkeeper. The players’ own characters have a list of their own.', building: 'Anyone who lives, rules, trades or dies in this world.' },
  pc: { game: 'One page for each player’s character. The Desk, the Lectern and the fights read the party from here.' },
  location: { game: 'Places sit inside each other: a region, its towns, a tavern in a town. Each lists what is inside it.' },
  shop: { game: 'A shop lists what it sells and its prices. Tick “Players can buy here”, and players who joined can buy from it themselves.' },
  faction: { game: 'Guilds, cults, courts and gangs: what each wants, and who stands with it.' },
  item: { game: 'Weapons, relics, letters and loot. An item can be carried by someone, or by the party.' },
  event: { game: 'What happened and when: each event takes its place on the Timeline.' },
  deity: { game: 'Gods, saints and powers, and what their followers do.' },
  lore: { game: 'Legends, histories and secrets: what people tell, and what is true.' },
  custom: { game: 'Pages of a kind you made for this world.' },
}

export function EmptyList({ world, type, customType, isGM, building }: { world?: World; type: EntityType; customType?: string; isGM: boolean; building: boolean }) {
  const label = typeLabel({ type, customType }, world)
  const many = /^[A-Z]{2}/.test(label.many) ? label.many : label.many.toLowerCase()
  const what = WHAT[type]
  const line = what && (building && what.building ? what.building : what.game)
  if (!isGM || !world || (type === 'custom' && !customType))
    return <Empty>No {many} yet.</Empty>
  return (
    <Empty>
      <p className="empty-list-what">
        No {many} yet. {line}
      </p>
      <span className="row wrap empty-list-first">
        <NewPageButton world={world} type={type} customType={customType} />
        {type === 'pc' && <ImportSheetButton worldId={world.id} system={world.system} label="Import a character sheet" />}
      </span>
    </Empty>
  )
}
