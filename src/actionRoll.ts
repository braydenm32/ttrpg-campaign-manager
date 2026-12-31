/**
 * The rolls of Blades in the Dark (and games built on it), as the app's dice box, a call for a roll and
 * search write them: a kind of roll, how many dice, and for an action roll its position and effect.
 *  - "risky 2", "controlled 3 great", "desperate 0 limited": an action roll from that position, with that
 *    effect (standard unless said); "action 2" is one with nothing said about either
 *  - "resist 2": a resistance roll. It always works: what it says is the stress it costs
 *  - "fortune 1": a fortune roll
 * Six-sided dice, and only the best one counts: a 6 is a full success, a 4 or 5 a partial one, 1 to 3 a
 * bad outcome, and two 6s a critical. With no dice at all it is two dice and the worse one, never a
 * critical. The number can be left off in a call for a roll ("risky"): each character then rolls their
 * own dots (ownDice). The rolling itself is in src/dice.ts; this file only reads and says.
 */

export type Position = 'controlled' | 'risky' | 'desperate'
export type Effect = 'limited' | 'standard' | 'great'
export interface Pool {
  kind: 'action' | 'resist' | 'fortune'
  /** How many dice; left out, whoever rolls has their own number. */
  dice?: number
  position?: Position
  effect?: Effect
}

export const POSITIONS: Position[] = ['controlled', 'risky', 'desperate']
export const EFFECTS: Effect[] = ['limited', 'standard', 'great']
/** The most dice a pool takes: an action of 4, with every bonus die there is, is well under it. */
export const MOST_DICE = 10

/** One of these rolls inside a pattern, with its number: for the places that must tell dice from words. */
export const POOL_WORDS = '(?:action|controlled|risky|desperate|resist|fortune)\\s*\\d{1,2}\\s*(?:limited|standard|great)?'
const POOL = /^(action|controlled|risky|desperate|resist|fortune)(\d{1,2})?(limited|standard|great)?$/

/** Reads one ("risky 2 great"), or undefined when it is something else. */
export function readPool(text: string): Pool | undefined {
  const m = text.toLowerCase().replace(/\s+/g, '').match(POOL)
  if (!m) return undefined
  const [, word, n, effect] = m
  const position = POSITIONS.find((p) => p === word)
  const kind = position ? 'action' : (word as Pool['kind'])
  if (effect && kind !== 'action') return undefined
  return { kind, ...(n === undefined ? {} : { dice: Number(n) }), ...(position ? { position } : {}), ...(effect ? { effect: effect as Effect } : {}) }
}

/** The same, written: "risky2great". A position with no effect named is taken as standard. */
export const writePool = (p: Pool) => `${p.kind === 'action' ? (p.position ?? 'action') : p.kind}${p.dice ?? ''}${p.effect && p.kind === 'action' ? p.effect : ''}`

/** Whether these dice leave the number to whoever rolls. */
export const ownDice = (dice: string) => {
  const p = readPool(dice)
  return !!p && p.dice === undefined
}

/** The same dice with a number of one's own put in. */
export function withDots(dice: string, dots: number) {
  const p = readPool(dice)
  return p ? writePool({ ...p, dice: Math.min(MOST_DICE, Math.max(0, Math.round(dots) || 0)) }) : dice
}

/** What a roll is, in words: "Risky action roll, 2 dice, great effect". */
export function poolName(p: Pool) {
  const what = p.kind === 'resist' ? 'Resistance roll' : p.kind === 'fortune' ? 'Fortune roll' : p.position ? `${p.position.charAt(0).toUpperCase()}${p.position.slice(1)} action roll` : 'Action roll'
  return [what, p.dice === undefined ? '' : p.dice === 1 ? '1 die' : p.dice ? `${p.dice} dice` : 'no dice', p.effect ? `${p.effect} effect` : ''].filter(Boolean).join(', ')
}

/** What came up, in the game's words (the position is in the roll's name, poolName). `faces` are the dice as rolled: two of them, the worse to keep, when the pool had none. */
export function poolResult(p: Pool, faces: number[]): { total: number; outcome: string; crit: boolean } {
  const none = !p.dice
  const total = none ? Math.min(...faces) : Math.max(...faces)
  const crit = !none && faces.filter((x) => x === 6).length > 1
  if (p.kind === 'resist') return { total, crit, outcome: crit ? 'Critical success: no stress, and clear 1' : total === 6 ? 'No stress' : `Take ${6 - total} stress` }
  if (p.kind === 'fortune') return { total, crit, outcome: crit ? 'Critical: an exceptional result' : total === 6 ? 'Good result' : total >= 4 ? 'Mixed result' : 'Bad result' }
  const result = crit ? 'Critical success' : total === 6 ? 'Full success' : total >= 4 ? 'Partial success' : 'Bad outcome'
  const effect = p.effect ?? (p.position ? 'standard' : undefined)
  // A critical does more than was agreed: one level up. A bad outcome mostly does nothing, so its effect isn't said.
  const does = !effect || total < 4 ? '' : !crit ? `${effect} effect` : effect === 'limited' ? 'standard effect, up from limited' : effect === 'standard' ? 'great effect, up from standard' : 'more than great effect'
  return { total, crit, outcome: [result, does].filter(Boolean).join(', ') }
}

// ---------- a character's own dice ----------

/** The twelve actions, under the attribute each one belongs to. */
export const ACTIONS: Record<string, string[]> = {
  Insight: ['Hunt', 'Study', 'Survey', 'Tinker'],
  Prowess: ['Finesse', 'Prowl', 'Skirmish', 'Wreck'],
  Resolve: ['Attune', 'Command', 'Consort', 'Sway'],
}

type Details = { key: string; value: string }[]
/** A rating as written: "2", "●●○○", "2 / 4". */
const rating = (v: string) => {
  const m = v.trim().match(/^(\d{1,2})(?:\s*\/\s*\d{1,2})?$/)
  if (m) return Number(m[1])
  return /^[●○•◦\s]+$/.test(v) && v.trim() ? (v.match(/[●•]/g)?.length ?? 0) : undefined
}

/**
 * How many dice a character's page gives them for a roll: the detail the roll is named for ("Skirmish",
 * or "Skirmish with the guard"). An attribute (Prowess) with no detail of its own is counted from its
 * actions, one die for each with a dot. Nothing found is no dice.
 */
export function dotsFor(fields: Details, label: string): number {
  const want = ` ${label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `
  const named = (name: string) => !!name.trim() && want.includes(` ${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `)
  for (const d of fields) {
    const n = named(d.key) ? rating(d.value) : undefined
    if (n !== undefined) return Math.min(MOST_DICE, n)
  }
  const attribute = Object.keys(ACTIONS).find(named)
  if (!attribute) return 0
  return ACTIONS[attribute].filter((a) => (rating(fields.find((d) => d.key.trim().toLowerCase() === a.toLowerCase())?.value ?? '') ?? 0) > 0).length
}
