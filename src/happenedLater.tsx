import { lazy, Suspense, useState } from 'react'
import type { Icon } from '@phosphor-icons/react'
import type { Entity, World } from './db'
import { StatusBadge } from './status'

/**
 * Something happened… (src/happened/) as the first screens reach it: the Desk and a page load with the
 * app, so its box, its cards and its sums (about 75 KB) come only when they are wanted. The More menu's
 * line loads with the menu's first opening; the “Still says…” cards and the Desk's lines only when the
 * world has a note of something that happened (`gmScreen.happened`, checked again by `notesOf` inside).
 */
const Button = lazy(() => import('./happened/HappenedBox').then((m) => ({ default: m.HappenedButton })))
const Cards = lazy(() => import('./happened/StillSays').then((m) => ({ default: m.StillSaysCards })))
const NotTold = lazy(() => import('./happened/StillSays').then((m) => ({ default: m.NotToldChip })))
const Feed = lazy(() => import('./happenedFeed'))

/** Whether the world has any note of something that happened (raw: `notesOf` cleans them once loaded). */
export const hasHappened = (world: Pick<World, 'gmScreen'> | null | undefined) => Object.keys(world?.gmScreen?.happened ?? {}).length > 0

/** “Something happened…” in a page's More menu, loaded the first time the menu is opened (`menuOpen`). */
export function HappenedMenuLine({ entity, world, menuOpen, onOpen }: { entity: Entity; world: World; menuOpen: boolean; onOpen?: () => void }) {
  const [wanted, setWanted] = useState(menuOpen)
  if (menuOpen && !wanted) setWanted(true)
  if (!wanted) return null
  return (
    <Suspense fallback={null}>
      <Button entity={entity} world={world} onOpen={onOpen} />
    </Suspense>
  )
}

/** The “Still says…” cards on a page, only in a world with something that happened. */
export function StillSaysLater({ page, world }: { page: Entity; world: World }) {
  if (!hasHappened(world)) return null
  return (
    <Suspense fallback={null}>
      <Cards page={page} world={world} />
    </Suspense>
  )
}

/**
 * A page's status in its strip of facts: as everyone has it, or for the GM “Dead · players not told”
 * with a Tell players button while something that happened to it waits (the owner's 21a).
 */
export function StatusOrNotTold({ page, world, isGM }: { page: Entity; world?: World | null; isGM: boolean }) {
  const now = <StatusBadge entity={page} showAlive />
  if (!isGM || !world || page.template || !world.gmScreen?.happened?.[page.id]) return now
  return (
    <Suspense fallback={now}>
      <NotTold page={page} world={world} />
    </Suspense>
  )
}

/** One Desk line, with its chip's icon (Something happened's own, which comes with the piece). */
export type StillSaysLine = { key: string; text: string; to: string; icon: Icon }

/** The Desk's “Still says…” lines, handed to `onLines` (none until loaded, and none without a note). */
export function StillSaysLines({ world, pages, onLines }: { world: World; pages: Entity[]; onLines: (lines: StillSaysLine[]) => void }) {
  if (!hasHappened(world)) return null
  return (
    <Suspense fallback={null}>
      <Feed world={world} pages={pages} onLines={onLines} />
    </Suspense>
  )
}
