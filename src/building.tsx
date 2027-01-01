import { useLiveQuery } from 'dexie-react-hooks'
import { buildingWorlds, db, type EntityType, type World } from './db'
import { FeatureRow } from './featureRow'
import { DiceFive } from '@phosphor-icons/react'
import { useWorld } from './hooks'
import { useParams } from 'react-router-dom'
import { resolveWorld, worldPath } from './paths'
import { useWalk } from './firstGame/walk'
import { useViewMode } from './viewMode'

/**
 * Worldbuilding worlds. A world with no campaign yet is one by itself, and "Hide game tools" (World
 * settings) makes any world one: the things for running a game (sessions, players, quests,
 * the table tools) leave the menus, the Desk and search, and pages say Private and Public instead
 * of GM only and Players can see this. Nothing is deleted and nothing about a page changes
 * underneath: Private is `visibility: 'gm'`, so starting a campaign brings every game tool back
 * with the secrets already kept. Players and wiki readers never get this face.
 */
export const isBuilding = (world: Pick<World, 'hideGame' | 'shared'> | null | undefined, campaigns: number | undefined) =>
  !!world && !world.shared && (!!world.hideGame || campaigns === 0)

/**
 * Whether the world on screen (or the one given) is a worldbuilding world. While the campaigns
 * are still being counted it keeps the last answer it had for that world (FRAME-4: a part of the
 * screen drawn while one was counting said “12 npcs”), and with none yet it answers by the switch
 * alone, so a campaign world never flashes the worldbuilding face on the way in.
 */
export function useBuilding(given?: World | null) {
  const here = useWorld().world
  const world = given === undefined ? here : given
  const worldId = world?.id
  const counted = useLiveQuery(async () => (worldId ? { worldId, n: await db.campaigns.where({ worldId }).count() } : undefined), [worldId])
  // (going from one world to another, the first answer can still be the other world's)
  const campaigns = counted?.worldId === worldId ? counted?.n : undefined
  // A world made “Running a game in it” whose Your first game walk is up on this device (src/firstGame/walk.ts)
  // is a game being set up: game words from the walk's first step, before its campaign is made. Nothing is written.
  const walk = useWalk(worldId)
  const settingUp = campaigns === 0 && !world?.hideGame && (walk?.state === 'on' || walk?.state === 'page')
  const known = campaigns !== undefined || !world || !!world.shared || !!world.hideGame
  const building = known ? isBuilding(world, campaigns) && !settingUp : !!worldId && buildingWorlds.has(worldId)
  // Labels are asked for in places that know only the world (typeLabel), so the answer is kept beside them.
  if (worldId && known) {
    if (building) buildingWorlds.add(worldId)
    else buildingWorlds.delete(worldId)
  }
  return building
}

/**
 * Kinds of page only a game has: a world with no game leaves player characters and quests out of
 * its lists of kinds (the owner's 6a: hide what can never apply), but never from a page that is one
 * already (`keep`). Shops and random tables stay: a world has those for their own sake.
 */
export const GAME_KINDS: readonly EntityType[] = ['pc', 'quest']
export const kindsFor = <T extends EntityType>(types: readonly T[], building: boolean, keep?: string) =>
  types.filter((t) => !building || !GAME_KINDS.includes(t) || t === keep)

/**
 * Whether the world on screen has no campaign on this device. A player or a reader of a wiki gets the
 * campaigns they may see, so a world with none reads as a wiki to them, in readers' words (PLAYERS-8:
 * People, not NPCs and player characters; no "the campaign"). Only labels hang on it: nothing shown
 * or sent changes. Undefined while still counting.
 */
export function useNoCampaign() {
  const worldId = useWorld().world?.id
  const n = useLiveQuery(async () => (worldId ? await db.campaigns.where({ worldId }).count() : undefined), [worldId])
  return n === undefined ? undefined : n === 0
}

/**
 * Whether the world is read as a plain wiki here: from its public link, or by the owner of a worldbuilding
 * world looking as “A reader” (the owner's question 23, December 2026, which took the place of his 7b's
 * Common Room there): then the menus, the front page and every screen are the ones the public link gives.
 * Looking as one player who has joined (`previewAs`) is still a player's Common Room, and so is the
 * Player side of a world with a game in it.
 */
export function useReading(given?: World | null) {
  const here = useWorld().world
  const world = given === undefined ? here : given
  const { isGM, previewAs } = useViewMode()
  const building = useBuilding(world)
  return !!world && (world.shared ? !!world.shared.token : building && !isGM && !previewAs)
}

/** The words that differ between a worldbuilding world and one with a game in it. */
export interface Words {
  building: boolean
  /** A page nobody else sees: "GM only" or "Private". */
  hidden: string
  /** A page others see: "Players can see this" or "Public". */
  shown: string
  /** The same where a phone has no room for it on one line: "Players see it" or "Public". */
  shownShort: string
  /** The notes box: "GM notes" or "Private notes". */
  notes: string
  /** Who never gets the hidden things, in a sentence: "players" or "readers of your wiki". */
  them: string
}
export const wordsFor = (building: boolean): Words =>
  building
    ? { building, hidden: 'Private', shown: 'Public', shownShort: 'Public', notes: 'Private notes', them: 'readers of your wiki' }
    : { building, hidden: 'GM only', shown: 'Players can see this', shownShort: 'Players see it', notes: 'GM notes', them: 'players' }

/** The words for the world on screen. */
export const useWords = () => wordsFor(useBuilding())

/**
 * The same words for the world in the address, read from the answer the frame keeps (its own
 * useBuilding fills `buildingWorlds`) rather than counting campaigns again: for small marks drawn many
 * times on one screen (the eye and lock beside each page in a list).
 */
export function useWordsHere() {
  const { worldId = '' } = useParams()
  return wordsFor(!!worldId && buildingWorlds.has(resolveWorld(worldId)))
}

/**
 * World settings › Features › Game tools: the switch that makes a world with a campaign a
 * worldbuilding world for a while. Said the positive way round: on is `hideGame` unset.
 */
export function GameToolsSettings({ world, update }: { world: World; update: (changes: Partial<World>) => unknown }) {
  const campaigns = useLiveQuery(() => db.campaigns.where({ worldId: world.id }).count(), [world.id])
  // With no campaign the game tools are away whatever the switch says, so it says Off, with the way to bring them in (WORLDBUILDING-10).
  if (campaigns === 0)
    return (
      <FeatureRow
        id="game"
        icon={DiceFive}
        name="Game tools"
        pitch="The Session area, quests, clocks, handouts and the table tools. Off, the world is for building in peace and pages say Private and Public. Nothing is deleted."
        kept="world"
        help="hideGame"
        status="Off"
        setUp={{ to: `${worldPath(world.id)}?campaign=start`, label: 'Start a campaign' }}
      >
        <p className="muted small">This world has no campaign yet, so the game tools are off. They come in with its first campaign.</p>
      </FeatureRow>
    )
  return (
    <FeatureRow
      id="game"
      icon={DiceFive}
      name="Game tools"
      pitch="The Session area, quests, clocks, handouts and the table tools. Off, the world is for building in peace and pages say Private and Public. Nothing is deleted."
      kept="world"
      help="hideGame"
      on={!world.hideGame}
      onChange={(on) => update({ hideGame: on ? undefined : true })}
    >
    </FeatureRow>
  )
}
