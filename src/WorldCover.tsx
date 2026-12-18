import type { CSSProperties, ReactNode } from 'react'
import { cleanCalendar, formatDate, WorldToday } from './calendar'
import { worldColor, type World } from './db'
import { Help, type HelpTopic } from './help'
import { useAssetUrl } from './hooks'
import { plainLinks } from './text'
import { useViewMode } from './viewMode'

/**
 * The top of a world's front page: its cover picture (or its colour), name, description and today's
 * date. `compact` is the Desk's slim band, with no date of its own: the top bar's date opens Date and
 * time, which has the same buttons (the owner's 17b: the Desk's second date went). Where the top
 * bar's date is only an icon (a phone, a tablet held upright) the slim band says the date in plain
 * words, with no buttons (`.world-cover-date`, shown only there).
 * `system` is the game to name, when it isn't the world's default (the Desk gives the game being played).
 */
export function WorldCover({ world, help = 'overview', compact = false, system, children }: { world: World; help?: HelpTopic; compact?: boolean; system?: string; children?: ReactNode }) {
  const { isGM } = useViewMode()
  const cover = useAssetUrl(world.coverId)
  return (
    <header className={`world-cover ${cover ? 'has-picture' : ''} ${compact ? 'compact' : ''}`} style={{ '--world': worldColor(world), '--cover': cover ? `url("${cover}")` : undefined } as CSSProperties}>
      <div className="world-cover-text">
        <h1>
          {world.name} <Help topic={help} />
        </h1>
        {world.description && <p>{plainLinks(world.description)}</p>}
        <span className="world-cover-meta">{system || world.system}</span>
        {compact && <CoverDate world={world} />}
      </div>
      <div className="world-cover-side">
        {!compact && <WorldToday world={world} isGM={isGM && !world.shared} />}
        {children}
      </div>
    </header>
  )
}

/** Today's date in the world as plain words, for the Desk's slim band where the top bar shows only an icon. */
function CoverDate({ world }: { world: World }) {
  const c = cleanCalendar(world.calendar)
  if (!c?.today) return null
  return <span className="world-cover-date">{formatDate(c, c.today)}</span>
}
