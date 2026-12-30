import { lookOfWorld, type Look } from './looks'
import type { World } from './db'

/**
 * Which look each world on this device was given (World.look), by the world's id. The app hears it from the
 * one list of worlds src/paths.ts keeps (setWorlds), and it is written down on the device for
 * public/look.js, which runs before the app and can't read the worlds. The record is written whole each time
 * from the worlds themselves, so one that is old or missing costs a single flash and is right afterwards.
 */
const KEY = 'atlas.worldLooks'
let looks: Map<string, Look | undefined> | undefined
const listeners = new Set<() => void>()

export function keepWorldLooks(worlds: Pick<World, 'id' | 'look'>[]) {
  looks = new Map(worlds.map((w) => [w.id, lookOfWorld(w)]))
  // (a world with no look is written down too, so a player's copy of one is never taken for the GM's own beside it)
  const record = JSON.stringify(Object.fromEntries([...looks].map(([id, look]) => [id, look ?? ''])))
  try {
    if (localStorage.getItem(KEY) !== record) localStorage.setItem(KEY, record)
  } catch {
    // Storage refused (a private window) or full: the world's look comes on once the app has read the worlds.
  }
  listeners.forEach((l) => l())
}

/** Whether the worlds have been read yet: until then only the record knows. */
export const worldLooksRead = () => !!looks
export const lookOfWorldId = (id: string) => looks?.get(id)
export const onWorldLooks = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
