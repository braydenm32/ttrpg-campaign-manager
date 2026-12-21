import { useEffect, useMemo } from 'react'
import { Lightning } from '@phosphor-icons/react'
import type { Entity, World } from './db'
import { useStillSaysNeeds } from './happened/useLines'
import type { StillSaysLine } from './happenedLater'

/**
 * The Desk's “Still says…” lines (src/happened/useLines.ts), worked out in a piece of its own that is
 * loaded only when the world has a note of something that happened (src/happenedLater.tsx), so the
 * Desk's first load doesn't carry the sums. It draws nothing: it hands the lines to Needs you.
 */
export default function StillSaysFeed({ world, pages, onLines }: { world: World; pages: Entity[]; onLines: (lines: StillSaysLine[]) => void }) {
  const found = useStillSaysNeeds(world, pages)
  const lines = useMemo(() => found.map((l) => ({ ...l, icon: Lightning })), [found])
  useEffect(() => onLines(lines), [lines, onLines])
  return null
}
