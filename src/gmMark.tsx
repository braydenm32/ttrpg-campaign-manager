import { Lock } from '@phosphor-icons/react'
import { useWordsHere } from './building'
import { Ico } from './icons'

/**
 * “GM only” (or “Private”) in words, with its lock and the edge every GM-only thing has: for a row that
 * sits among rows players know, where a tint or a small icon is too easy to miss (docs/notes/looks.md,
 * “Never by colour alone”). A name in a list has the small lock instead (VisibilityBadge, SeenMark).
 */
export function GmMark() {
  const words = useWordsHere()
  return (
    <span className="gm-mark">
      <Ico as={Lock} /> {words.hidden}
    </span>
  )
}
