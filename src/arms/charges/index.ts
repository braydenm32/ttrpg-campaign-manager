/** Every charge the maker knows. A new one is a new entry in its group's file: nothing else needs to change. */
import { BEASTS } from './beasts'
import { BEASTS2 } from './beasts2'
import { BIRDS } from './birds'
import { BUILDINGS } from './buildings'
import { MONSTERS } from './monsters'
import { PEOPLE } from './people'
import { PLANTS } from './plants'
import { SHAPES } from './shapes'
import { THINGS } from './things'
import type { Art, Charge, Posture } from './types'
import { WATER } from './water'
import { WEAPONS } from './weapons'

export type { Art, Charge, ChargeGroup, Posture } from './types'
export { CHARGE_GROUPS, CHARGE_GROUP_NAMES } from './types'

export const CHARGES: Charge[] = [...SHAPES, ...BEASTS, ...BEASTS2, ...BIRDS, ...MONSTERS, ...WATER, ...PLANTS, ...WEAPONS, ...BUILDINGS, ...THINGS, ...PEOPLE]
const BY_ID = new Map(CHARGES.map((c) => [c.id, c]))
export const chargeOf = (id: string): Charge | undefined => BY_ID.get(id)

/** The ways a long charge can lie. Upright has no word of its own. */
export const LYING: { id: string; word: string; plain: string; turn: number }[] = [
  { id: '', word: '', plain: 'Upright', turn: 0 },
  { id: 'fesswise', word: 'fesswise', plain: 'Lying across', turn: -90 },
  { id: 'bendwise', word: 'bendwise', plain: 'Slanting', turn: -45 },
]

/** The ways a charge can stand, as the maker lists them. */
export function posturesOf(c: Charge | undefined): { id: string; word: string; plain: string }[] {
  if (c?.postures?.length) return c.postures
  if (c?.long) return LYING
  return []
}

/** A disc stands in for a charge this version doesn't know (one from a later version). */
const UNKNOWN: Art = { d: 'M50,6A44,44 0 1,1 49.99,6Z' }

/** The drawing for a charge standing a given way, and how far it is turned. */
export function artOf(what: string, posture?: string): { art: Art; turn: number; posture?: Posture } {
  const c = chargeOf(what)
  if (!c) return { art: UNKNOWN, turn: 0 }
  if (c.postures?.length) {
    const p = c.postures.find((x) => x.id === posture) ?? c.postures[0]
    return { art: p.art, turn: 0, posture: p }
  }
  const lying = c.long ? LYING.find((x) => x.id === posture) : undefined
  return { art: c.art ?? UNKNOWN, turn: lying?.turn ?? 0 }
}

/** The posture's word for the blazon, or nothing. Only the main charges lie (`lies`): the small ones follow what they are on. */
export function postureWord(what: string, posture?: string, lies = true): string {
  const c = chargeOf(what)
  if (c?.postures?.length) return (c.postures.find((x) => x.id === posture) ?? c.postures[0]).word
  if (c?.long && lies) return LYING.find((x) => x.id === posture)?.word ?? ''
  return ''
}

/** Two of a long thing can be crossed (two swords in saltire); so can a charge from a later version, which may be one. */
export const canCross = (what: string): boolean => {
  const c = chargeOf(what)
  return !c || !!c.long
}

/** Whether a charge has a way it faces, so can face the other way. */
export const canFace = (what: string): boolean => {
  const c = chargeOf(what)
  return !c || !!c.faces
}
