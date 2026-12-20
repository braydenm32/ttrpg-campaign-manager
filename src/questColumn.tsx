import { useState, type ReactNode } from 'react'

/** How many cards a column of the quest board shows before it folds with "Show all". */
export const FOLD_AFTER = 8

const key = (worldId: string, stage: string) => `quests.unfolded.${worldId}.${stage}`

/**
 * Whether one column of the quest board is open in full, kept on this device per world and column
 * (localStorage), so a long Hook column stays folded and an opened one stays open.
 */
function useColumnOpen(worldId: string, stage: string): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(key(worldId, stage)) === '1'
    } catch {
      return false
    }
  })
  const set = (v: boolean) => {
    setOpen(v)
    try {
      if (v) localStorage.setItem(key(worldId, stage), '1')
      else localStorage.removeItem(key(worldId, stage))
    } catch {
      // Private browsing: it just isn't remembered.
    }
  }
  return [open, set]
}

/**
 * The cards a column shows: the one just added first (even when the column is folded), then the
 * rest in their order, cut at `FOLD_AFTER` unless the column is open.
 */
export function columnCards<T extends { id: string }>(list: T[], open: boolean, justAdded?: string): T[] {
  const added = justAdded ? list.find((t) => t.id === justAdded) : undefined
  const ordered = added ? [added, ...list.filter((t) => t !== added)] : list
  return open || ordered.length <= FOLD_AFTER ? ordered : ordered.slice(0, FOLD_AFTER)
}

/**
 * The cards of one column of the quest board, folded after `FOLD_AFTER` with "Show all N"; a quest
 * just added comes first with a highlight, folded or not. `card` draws one quest.
 */
export function FoldedCards<T extends { id: string }>({ worldId, stage, list, justAdded, card }: { worldId: string; stage: string; list: T[]; justAdded?: string; card: (t: T, isNew: boolean) => ReactNode }) {
  const [open, setOpen] = useColumnOpen(worldId, stage)
  const cards = columnCards(list, open, justAdded)
  return (
    <>
      {cards.map((t) => (
        <div key={t.id} className={t.id === justAdded ? 'quest-just-added' : undefined}>
          {card(t, t.id === justAdded)}
        </div>
      ))}
      {list.length > FOLD_AFTER && (
        <button type="button" className="link quest-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Show fewer' : `Show all ${list.length}`}
        </button>
      )}
    </>
  )
}
