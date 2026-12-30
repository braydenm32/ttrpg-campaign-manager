import { useEffect, useSyncExternalStore } from 'react'
import type { World } from './db'
import { useWorld } from './hooks'

/**
 * “Filter coarse words in what players write” (the owner's 3a, LAUNCH-4): slurs in what a player wrote
 * show to everyone else as their first letter and dots. Only what is shown is changed: nothing is ever
 * stopped from being typed, and what was typed is what is kept. On unless the GM switches it off for
 * the world (`World.coarseWords`, which players' apps get with the world; it is only a yes or no).
 *
 * People's names are filtered as they arrive (src/cloud/players.ts), so every screen that shows one has
 * it done. Everything else (group notes, questions, downtime, stars and wishes, suggested edits, new
 * characters, a character's own write-up) goes through `useSoftWords` where it is drawn. A text box
 * someone edits shows the words as they are, or the dots would be saved over them.
 *
 * The list of words (src/softWordList.ts) is fetched the first time something is to be shown.
 */

type Soften = (text: string) => string

let ready: Soften | undefined
let loading: Promise<Soften> | undefined
const listeners = new Set<() => void>()
const asIs: Soften = (t) => t

/** The filter, fetched once. If the list can't be fetched, what was written shows as it is: a note is never lost for want of it. */
export function loadSoftWords(): Promise<Soften> {
  return (loading ??= import('./softWordList').then(
    ({ softener, COARSE, FINE_AFTER }) => {
      ready = softener(COARSE, FINE_AFTER)
      listeners.forEach((l) => l())
      return ready
    },
    () => {
      loading = undefined
      ready = asIs
      listeners.forEach((l) => l())
      return asIs
    },
  ))
}

/** Whether the world filters coarse words: yes, unless its GM said otherwise. */
export const softens = (world: Pick<World, 'coarseWords'> | null | undefined) => !world?.coarseWords

/** The filter for a world's names, for code that isn't a screen. */
export const softFor = async (world: Pick<World, 'coarseWords'> | null | undefined): Promise<Soften> => (softens(world) ? loadSoftWords() : asIs)

/**
 * How to show what a player wrote in the world on screen. For the blink before the list has come, “…”
 * stands in, so a word it would hide never flashes up first.
 */
export function useSoftWords(): Soften {
  const { world } = useWorld()
  const on = softens(world)
  const soften = useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    () => ready,
  )
  useEffect(() => {
    if (on) void loadSoftWords()
  }, [on])
  return !on ? asIs : (soften ?? ((t) => (t ? '…' : t)))
}
