import { meanOf } from './voiceSums'

/**
 * Voices kept on this device for "Tell voices apart" (src/ai/voices.ts): the voice print of each
 * name given to a voice in a world, and the prints of each recording's letters until they're named.
 * In localStorage only: never in the world, a backup or the cloud, since a voice print is personal.
 */

const VOICES = (worldId: string) => `codex.voices.${worldId}`
const PRINTS = 'codex.voicePrints'
/** Recordings whose letters' prints are kept for naming, newest last. */
const MOST_RECORDINGS = 20

interface SavedVoice {
  name: string
  v: number[]
}

const read = <T>(key: string, empty: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? empty
  } catch {
    return empty
  }
}
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage full or blocked: the voices aren't remembered on this device.
  }
}
const short = (v: ArrayLike<number>) => Array.from(v, (x) => Math.round(x * 1e4) / 1e4)

/** Voices named in this world's transcripts on this device. */
export const savedVoices = (worldId: string) => read<SavedVoice[]>(VOICES(worldId), [])

/** Forgets every voice this device knows in this world, and the prints of its recordings' letters. */
export function forgetVoices(worldId: string, assetIds: string[]) {
  try {
    localStorage.removeItem(VOICES(worldId))
  } catch {
    // Storage blocked: nothing was kept.
  }
  const prints = read<Record<string, Record<string, number[]>>>(PRINTS, {})
  for (const id of assetIds) delete prints[id]
  write(PRINTS, prints)
}

/** Keeps the print of each letter of one recording, for when the GM names them. */
export function keepPrints(assetId: string, prints: Record<string, ArrayLike<number>>) {
  const all = read<Record<string, Record<string, number[]>>>(PRINTS, {})
  delete all[assetId]
  all[assetId] = Object.fromEntries(Object.entries(prints).map(([l, v]) => [l, short(v)]))
  const ids = Object.keys(all)
  for (const old of ids.slice(0, Math.max(0, ids.length - MOST_RECORDINGS))) delete all[old]
  write(PRINTS, all)
}

/**
 * A letter named: its voice is kept under that name in this world (averaged with the voice kept
 * under it already, so it settles over a few sessions). A name taken off forgets nothing.
 */
export function rememberVoice(worldId: string, assetId: string, label: string, name: string) {
  const print = read<Record<string, Record<string, number[]>>>(PRINTS, {})[assetId]?.[label]
  const who = name.trim()
  if (!print || !who) return
  const voices = savedVoices(worldId)
  const same = voices.find((v) => v.name.toLowerCase() === who.toLowerCase())
  const v = same && same.v.length === print.length ? meanOf([same.v, print]) : print
  write(VOICES(worldId), [...voices.filter((x) => x !== same), { name: who, v: short(v) }])
}
