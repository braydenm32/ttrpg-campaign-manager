import type { Entity } from './db'
import { hpPair } from './encounters'

/**
 * A character page's hit points detail: which one it is, what it says and how its words change. Only
 * sums, no database, so the merge of two devices (src/cloud/ownSends.ts) and its tests can use them.
 */

/** Same rule as the player's HP tile (src/players/sheetGlance.tsx HP_KEY), which a page shares. */
export const HP_KEY = /^(hp|hit points|health)/i

/** Where a page keeps the hit points both sides use: the first one that isn't GM-only and has a number. */
export function pageHpIndex(e: Entity) {
  return e.fields.findIndex((f) => !f.gm && HP_KEY.test(f.key.trim()) && hpPair(f.value).hp !== null)
}

/** The hit points on a page, now and at most, or undefined if it has none both sides can use. */
export function pageHp(e: Entity) {
  const i = pageHpIndex(e)
  return i < 0 ? undefined : hpPair(e.fields[i].value)
}

/**
 * The detail's new words, in the way it was written: “13 / 20” stays a pair ("9 / 20"), and a lone
 * “13” becomes “9 / 13” once it's below the most (so the most isn't lost).
 */
export function hpWords(old: string, hp: number, max: number | null | undefined) {
  const pair = old.match(/(\d+)(\s*(?:\/|of|out of)\s*)(\d+)/i)
  if (pair) return old.replace(pair[0], `${hp}${pair[2]}${max ?? pair[3]}`)
  if (max != null && max !== hp) return `${hp} / ${max}`
  const lone = old.match(/\d+/)
  return lone ? old.replace(lone[0], String(hp)) : String(hp)
}
