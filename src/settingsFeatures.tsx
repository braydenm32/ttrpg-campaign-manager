import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowsCounterClockwise, Books, ChatCircleDots, DeviceTablet, Hexagon, MagnifyingGlass, MusicNotes, PenNib, Stack } from '@phosphor-icons/react'
import type { World } from './db'
import { FeatureRow } from './featureRow'
import { GameToolsSettings, useBuilding, useNoCampaign, useWords } from './building'
import { aiHidden, HideAiSettings } from './ai/hidden'
import { PlayersAskSettings } from './ai/playersAsk'
import { oneShotOf } from './oneShot'
import { worldPath } from './paths'
import { MasterPinBox } from './masterPinBox'
import { hasPin } from './masterPin'
import { Help } from './help'

/**
 * World settings › Features: every big tool in one list, each with a line on what it is for, where
 * its choice is kept, an On/Off switch where the tool has a real one (game tools, AI tools), and the
 * way to set it up. The switches live only here; One-shot and the world's map pieces are set up in
 * Advanced, the Archivist for players opens out under its own line.
 */
export function FeaturesSettings({ world, update }: { world: World; update: (patch: Partial<World>) => unknown }) {
  const building = useBuilding(world)
  const { them } = useWords()
  // With no campaign the game tools have no switch, only “Start a campaign” (WORLDBUILDING-10).
  const noCampaign = useNoCampaign()
  const [params] = useSearchParams()
  const at = params.get('at')
  // ?at=players-ask (an old address, or Find a setting) opens the Archivist's settings out.
  const [asking, setAsking] = useState(at === 'players-ask')
  const [seenAt, setSeenAt] = useState(at)
  if (at !== seenAt) {
    setSeenAt(at)
    if (at === 'players-ask') setAsking(true)
  }
  const w = worldPath(world.id)
  const os = !!oneShotOf(world)
  const ai = !aiHidden(world)
  return (
    <>
      <p className="muted">The big tools of the app, each with what it is for. {noCampaign ? 'AI tools can be switched off here: off, they leave the menus, and nothing in them is deleted.' : 'Game tools and AI tools can be switched off here: off, they leave the menus, and nothing in them is deleted.'} The rest open where they are set up.</p>
      {/* The two real switches first, apart from the tools that are only opened from here (FRAME-32). */}
      <h2 className="feature-heading">Switched on and off here</h2>
      <ul className="feature-list">
        <GameToolsSettings world={world} update={update} />
        <HideAiSettings world={world} update={update} setUp={`${w}/settings?tab=device&at=ai-keys`} />
      </ul>
      <h2 className="feature-heading">Set up where they are used</h2>
      <ul className="feature-list">
        {ai && (
          <FeatureRow
            id="archivist"
            icon={Books}
            name={building ? 'Readers ask the Archivist' : 'Players ask the Archivist'}
            pitch={building ? 'Once you share this world, the people who join it can ask about it, answered only from what they can read, on your Claude key, up to a limit you set.' : 'Your players ask about the world from their Common Room, answered only from what they can read, on your Claude key, up to a limit you set.'}
            kept="world"
            help="playersAsk"
            status={world.playersAsk ? 'On' : 'Off'}
            setUp={{ onClick: () => setAsking(!asking), open: asking }}
          >
            {asking && <PlayersAskSettings world={world} update={update} />}
          </FeatureRow>
        )}
        {!building && (
          <FeatureRow
            id="feature-oneshot"
            icon={ArrowsCounterClockwise}
            name="One-shot"
            pitch="Run the world again and again: after each game, reset it to the starting point you saved."
            kept="world"
            help="oneShot"
            status={os ? 'On' : 'Off'}
            setUp={{ to: `${w}/settings?tab=advanced&at=oneshot` }}
          />
        )}
        <FeatureRow
          id="feature-stories"
          icon={PenNib}
          name="Stories"
          pitch={`Write the world’s tales as books, chapter by chapter, and share chapters with ${them} when they’re ready.`}
          kept="world"
          help="stories"
          setUp={{ to: `${w}/stories`, label: 'Open' }}
        />
        {!building && (
          <FeatureRow
            id="feature-hexcrawl"
            icon={Hexagon}
            name="Hexcrawl"
            pitch="Numbered hexes over a map, explored one at a time, with the hours each takes and an encounter table. Set on each map, in Map settings."
            kept="world"
            help="hexcrawl"
            setUp={{ to: `${w}/maps`, label: 'Maps' }}
          />
        )}
        {!building && (
          <FeatureRow
            id="master-pin"
            icon={DeviceTablet}
            name="Table screen with touch"
            pitch={
              <>
                The table screen on a touchscreen in the middle of the table: the map you’re showing, as players see it, for everyone to move tokens on. Tick “Usable with a touchscreen” beside the Table screen button (at Show players, or while you show something) and that button opens it; this device remembers the tick. Its GM corner opens with this PIN. <Help topic="gmCorner" />
              </>
            }
            kept="world"
            help="masterScreen"
            status={hasPin(world.gmScreen?.masterPin) ? 'PIN set' : 'No PIN'}
          >
            <MasterPinBox world={world} />
          </FeatureRow>
        )}
        {!building && (
          <FeatureRow
            id="feature-sounds"
            icon={MusicNotes}
            name="Music and Syrinscape"
            pitch="Music and ambience for the table, from your own sounds or a Syrinscape mood."
            kept="world"
            help="soundboard"
            setUp={{ to: `${w}/sounds`, label: 'Open' }}
          />
        )}
        {!building && (
          <FeatureRow
            id="feature-discord"
            icon={ChatCircleDots}
            name="Discord posts"
            pitch="Post recaps and session dates to your group’s Discord channel."
            kept="device"
            help="discord"
            setUp={{ to: `${w}/settings?tab=device&at=discord` }}
          />
        )}
        <FeatureRow
          id="feature-lookup"
          icon={MagnifyingGlass}
          name="Look it up"
          pitch={building ? 'Search Wikipedia, Beast lore, two museums and other worldbuilding references, and keep what you find as a page.' : 'Search the open rules and fan wikis for your game, and keep what you find as a page.'}
          help="lookup"
          setUp={{ to: `${w}/lookup`, label: 'Open' }}
        />
        <FeatureRow
          id="feature-packs"
          icon={Stack}
          name="Map packs"
          pitch="Your own pictures as map pieces, for any of your worlds."
          kept="account"
          help="mapPacks"
          setUp={{ to: `${w}/packs`, label: 'Open' }}
        >
          <p className="muted small">
            Switch a pack on for this world in <Link to={`${w}/settings?tab=advanced&at=packs`}>Advanced › Map pieces</Link>.
          </p>
        </FeatureRow>
      </ul>
    </>
  )
}
