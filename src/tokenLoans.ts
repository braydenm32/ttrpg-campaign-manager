import type { TokenLoans } from './db'

/**
 * The players a token is lent to (gmScreen.tokenLoans, "Let … move this" on its card), as they may be
 * used: user ids only, a few at most. On its own, with nothing to load, so the party's sight
 * (src/mapSight.ts: a token lent to a player is one of the party's eyes) reads loans the same way the
 * tokens' own sums do (src/mapTokens.ts, which hands it on) without loading those.
 */
export function lentTo(loans: TokenLoans | undefined, pinId: string): string[] {
  const list = loans && typeof loans === 'object' && Object.hasOwn(loans, pinId) ? loans[pinId] : undefined
  return Array.isArray(list) ? [...new Set(list.filter((u): u is string => typeof u === 'string' && !!u && u.length <= 64))].slice(0, 12) : []
}
