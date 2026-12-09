import { useLiveQuery } from 'dexie-react-hooks'
import { buildingWorlds, db, type World } from './db'
import { Help } from './help'
import { useWorld } from './hooks'

/**
 * Worldbuilding worlds. A world with no campaign yet is one by itself, and "Hide game tools" (World
 * settings) makes any world one: the things for running a game (sessions, players, quests, threads,
 * the table tools) leave the menus, the Desk and search, and pages say Private and Public instead
 * of GM only and Players can see this. Nothing is deleted and nothing about a page changes
 * underneath: Private is `visibility: 'gm'`, so starting a campaign brings every game tool back
 * with the secrets already kept. Players and wiki readers never get this face.
 */
export const isBuilding = (world: Pick<World, 'hideGame' | 'shared'> | null | undefined, campaigns: number | undefined) =>
  !!world && !world.shared && (!!world.hideGame || campaigns === 0)

/**
 * Whether the world on screen (or the one given) is a worldbuilding world. While the campaigns
 * are still being counted it answers by the switch alone, so a campaign world never flashes the
 * worldbuilding face on the way in.
 */
export function useBuilding(given?: World | null) {
  const here = useWorld().world
  const world = given === undefined ? here : given
  const worldId = world?.id
  const campaigns = useLiveQuery(async () => (worldId ? await db.campaigns.where({ worldId }).count() : undefined), [worldId])
  const building = isBuilding(world, campaigns)
  // Labels are asked for in places that know only the world (typeLabel), so the answer is kept beside them.
  if (worldId) {
    if (building) buildingWorlds.add(worldId)
    else buildingWorlds.delete(worldId)
  }
  return building
}

/** The words that differ between a worldbuilding world and one with a game in it. */
export interface Words {
  building: boolean
  /** A page nobody else sees: "GM only" or "Private". */
  hidden: string
  /** A page others see: "Players can see this" or "Public". */
  shown: string
  /** The notes box: "GM notes" or "Private notes". */
  notes: string
  /** Who never gets the hidden things, in a sentence: "players" or "readers of your wiki". */
  them: string
}
export const wordsFor = (building: boolean): Words =>
  building
    ? { building, hidden: 'Private', shown: 'Public', notes: 'Private notes', them: 'readers of your wiki' }
    : { building, hidden: 'GM only', shown: 'Players can see this', notes: 'GM notes', them: 'players' }

/** The words for the world on screen. */
export const useWords = () => wordsFor(useBuilding())

/** World settings › "Game tools in this world": the switch that makes a world with a campaign a worldbuilding world for a while. */
export function GameToolsSettings({ world, update }: { world: World; update: (changes: Partial<World>) => unknown }) {
  const campaigns = useLiveQuery(() => db.campaigns.where({ worldId: world.id }).count(), [world.id])
  return (
    <section id="settings-game">
      <h2>
        Game tools in this world <Help topic="hideGame" />
      </h2>
      <label className="check">
        <input type="checkbox" checked={!!world.hideGame} onChange={(e) => update({ hideGame: e.target.checked || undefined })} />
        <span>
          Hide game tools
          <br />
          <span className="muted small">
            For building the world in peace: no Session area, quests, threads, clocks, handouts or table tools in the menus, and pages say Private and Public. Nothing is deleted: untick it and they’re back.
          </span>
        </span>
      </label>
      {campaigns === 0 && !world.hideGame && (
        <p className="muted small">This world has no campaign yet, so the game tools are tucked away already. They appear when you start a campaign (on the Desk).</p>
      )}
    </section>
  )
}
