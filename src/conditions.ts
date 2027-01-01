import type { LecternState, World } from './db'
import { changeScreen } from './changeScreen'
import { gameOf } from './sheetSetup'
import { toast } from './undo'

/**
 * Conditions that end in a small number, on a combatant (the owner's question 19, CODE-6). Most say how
 * long: “Burning 2” is two turns, and goes down by one at the end of each of the combatant's turns. Some
 * say how bad: “Exhausted 2” is the second level of it, and stays until somebody rests. Which is which is a
 * list for each game (LEVELS), and the GM can turn any of them round on the condition itself: that is kept
 * for the world (`gmScreen.conditionCounts`, by the condition's name without its number).
 */

const NUMBERED = /^(.*\S)\s+(\d{1,2})$/
/** The number belongs to something else (“ends round 5”, “save DC 15”): no level and no turns. */
const OTHER = /\b(rounds?|ends?|until|dc)\b/i

/** A condition's name and its number (“Exhausted 2”), when the number is a level or turns left. */
export function numberedCondition(k: string) {
  const m = k.trim().match(NUMBERED)
  const n = m ? Number(m[2]) : 0
  return m && n > 0 && n <= 10 && !OTHER.test(m[1]) ? { name: m[1], n } : undefined
}

/** Levels in every game, known to the app or not: nobody means “Wounded for two turns”. */
const LEVELS = ['exhausted', 'exhaustion', 'fatigue', 'wounded', 'wounds', 'dying', 'doomed', 'drained', 'sickened', 'enfeebled', 'clumsy', 'stupefied', 'hunger', 'hungry', 'stress', 'harm', 'corruption']
/**
 * And in one game only. Pathfinder 2e counts actions with Slowed and Stunned and damage with Persistent damage
 * (its Frightened does go down by itself each turn); in D&D “Stunned 2” is two turns. The first editions say a
 * number for the damage each turn (Bleed, and Starfinder's Burning) or for negative levels (Energy drained); the
 * rest of theirs are for so many rounds. Blades in the Dark's harm has a level and heals between scores.
 */
const GAME_LEVELS: Record<string, string[]> = {
  pf2: ['slowed', 'stunned', 'persistent', 'persistent damage', 'persistent bleed', 'persistent fire', 'persistent acid', 'persistent cold', 'persistent electricity', 'persistent poison'],
  pf1: ['bleed', 'energy drained'],
  sf1: ['bleed', 'bleeding', 'burn', 'burning'],
  vampire: ['impaired'],
  blades: ['lesser harm', 'moderate harm', 'severe harm'],
}

/** What the GM has turned round, by the condition's name in small letters: true counts down, false stays. */
export type ConditionCounts = Record<string, boolean>
export interface CountRules {
  system?: string
  counts?: ConditionCounts
}

const keyOf = (name: string) => name.trim().toLowerCase()

/** Whether this name's number is turns left (it counts down), before the GM has said anything. */
export function countsByItself(name: string, system?: string) {
  const key = keyOf(name)
  return !/\blevels?\b/.test(key) && !LEVELS.includes(key) && !(GAME_LEVELS[gameOf(system)] ?? []).includes(key)
}

/** Whether a condition goes down by one at the end of the combatant's turn. */
export function countsDown(k: string, { system, counts }: CountRules = {}) {
  const c = numberedCondition(k)
  if (!c) return false
  const own = counts && Object.hasOwn(counts, keyOf(c.name)) ? counts[keyOf(c.name)] : undefined
  return typeof own === 'boolean' ? own : countsByItself(c.name, system)
}

/** A condition as a chip says it: “Burning 2” is “Burning · 2 rounds”, so the number reads as rounds left. A level is as written. */
export function conditionWords(k: string, rules?: CountRules) {
  const c = countsDown(k, rules) ? numberedCondition(k) : undefined
  return c ? `${c.name} · ${c.n} round${c.n === 1 ? '' : 's'}` : k
}

/** One number counted down: what it said, what it says now (nothing once it has run out), and where in the list it stood. */
export interface Tick {
  was: string
  now?: string
  at: number
}

/** Ticks a combatant's counting conditions down by one. Returns the ones that just ran out; `ticks` is filled with each number counted down, for untick. */
export function tickConditions(c: { conditions: string[] }, rules?: CountRules, ticks: Tick[] = []) {
  const ended: string[] = []
  c.conditions = c.conditions.flatMap((k, at) => {
    const x = countsDown(k, rules) ? numberedCondition(k) : undefined
    if (!x) return [k]
    const now = x.n > 1 ? `${x.name} ${x.n - 1}` : undefined
    ticks.push({ was: k, now, at })
    if (now) return [now]
    ended.push(x.name)
    return []
  })
  return ended
}

/**
 * Gives back only the numbers a tick counted down, on the list as it is now: a condition added since stays,
 * one taken off since stays off, and a number changed by hand since is left as it was set. One that ran out
 * comes back in its place, unless the combatant has been given it again.
 */
export function untick(c: { conditions: string[] }, ticks: Tick[]) {
  const list = c.conditions.map((k) => ({ k, back: false }))
  const nameOf = (k: string) => keyOf(numberedCondition(k)?.name ?? k)
  for (const { was, now } of ticks) {
    const there = now && list.find((x) => !x.back && x.k === now)
    if (there) Object.assign(there, { k: was, back: true })
  }
  for (const { was, now, at } of ticks) if (!now && !list.some((x) => !x.back && nameOf(x.k) === nameOf(was))) list.splice(at, 0, { k: was, back: true })
  c.conditions = list.map((x) => x.k)
}

/** Whether anyone in the fight has a condition the GM's own choices could matter to (so nothing is read otherwise). */
export const anyNumbered = (combat: LecternState['combat'] | undefined) => !!combat?.combatants.some((c) => c.conditions.some((k) => numberedCondition(k)))

/** The GM's choices, read defensively: a file or another device may have anything here. */
export function countsOf(world: Pick<World, 'gmScreen'> | null | undefined): ConditionCounts | undefined {
  const c = world?.gmScreen?.conditionCounts
  return c && typeof c === 'object' && !Array.isArray(c) ? c : undefined
}

/** Turns a condition round for the whole world, or back to the game's own way (nothing kept then), with an Undo. */
export async function setCounts(worldId: string, name: string, down: boolean, system?: string) {
  const key = keyOf(name)
  let was: boolean | undefined
  const put = (to: boolean | undefined) =>
    changeScreen(worldId, (g) => {
      const all = { ...countsOf({ gmScreen: g }) }
      was = all[key]
      if (to === undefined) delete all[key]
      else all[key] = to
      if (Object.keys(all).length) g.conditionCounts = all
      else delete g.conditionCounts
    })
  await put(down === countsByItself(name, system) ? undefined : down)
  const before = was
  toast(down ? `${name} now goes down by one each turn, on everyone in this world.` : `${name} now stays as it is until you change it, on everyone in this world.`, () => put(before))
}
