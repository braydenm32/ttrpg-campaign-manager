import { newId, type Combatant, type Encounter, type EncounterFoe, type Entity, type LecternState } from './db'
import { roll } from './dice'

const field = (e: Entity, pattern: RegExp) => e.fields.find((f) => pattern.test(f.key.trim()))?.value
export const fieldOf = field

export const numberFrom = (text: string | undefined) => {
  const m = text?.match(/\d+/)
  return m ? Number(m[0]) : null
}

/** The ready-made conditions offered on every fighter. Anything else is typed in by the GM. */
export const CONDITIONS = ['Blinded', 'Charmed', 'Concentrating', 'Deafened', 'Exhausted', 'Frightened', 'Grappled', 'Hidden', 'Incapacitated', 'Invisible', 'Paralysed', 'Petrified', 'Poisoned', 'Prone', 'Restrained', 'Stunned', 'Unconscious']

/**
 * The conditions on a fighter that its player may be told about: only ready-made ones from the world's list ("Poisoned",
 * "Frightened 2"), never one the GM typed in ("Charmed by the Duke", "Cursed (doesn't know yet)").
 */
export const sayableConditions = (conditions: string[], list: string[] = CONDITIONS) =>
  conditions.filter((k) => {
    const base = k.trim().replace(/\s+\d{1,2}$/, '').toLowerCase()
    return list.some((c) => c.toLowerCase() === base)
  })

export const detailKey = (k: string) => k.trim().toLowerCase()
const norm = detailKey

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A character's value for a detail, by name. Without a detail of that name, a number written after
 * the name inside a longer detail counts too, so "AC" finds 15 in a stat line like "AC 15 (leather), HP 13".
 */
export function detailOf(e: Entity, key: string) {
  const own = e.fields.find((f) => norm(f.key) === norm(key))?.value
  if (own !== undefined) return own
  const k = key.trim()
  if (!k) return ''
  const re = new RegExp(`(?:^|[\\s,;(])${escape(k)}\\s*:?\\s*([+-]?\\d+)`, 'i')
  for (const f of e.fields) {
    const m = f.value.match(re)
    if (m) return m[1]
  }
  return ''
}

// A field named for it, else the number written after "HP" or "AC" in a longer stat line ("5e: AC 15 (leather), HP 13"), GM fields included: this is the GM's screen.
const hpOf = (e: Entity) => hpPairOf(e).hp

/** "13 / 20", "13 of 20" or "13 out of 20": 13 now, 20 at most. A lone number is both. */
export function hpPair(text: string | undefined): { hp: number | null; max: number | null } {
  const m = text?.match(/(\d+)\s*(?:\/|of|out of)\s*(\d+)/i)
  if (m) return { hp: Number(m[1]), max: Math.max(Number(m[1]), Number(m[2])) }
  const hp = numberFrom(text)
  return { hp, max: hp }
}

/** A page's hit points, now and at most: a detail named for them, else "HP 13/20" inside a longer stat line. */
function hpPairOf(e: Entity) {
  const own = field(e, /^(hp|hit points|health)$/i)
  if (own !== undefined && numberFrom(own) !== null) return hpPair(own)
  for (const f of e.fields) {
    const m = f.value.match(/(?:^|[\s,;(])(?:hp|hit points)\s*:?\s*(\d+(?:\s*(?:\/|of|out of)\s*\d+)?)/i)
    if (m) return hpPair(m[1])
  }
  return { hp: null, max: null }
}
/** Starfinder 1e's two armour classes, energy and kinetic, as one short word for the fighter's line: "E12/K14". */
const twoAcs = (e: Entity) => {
  const eac = field(e, /^(eac|energy ac|energy armou?r class)$/i)
  const kac = field(e, /^(kac|kinetic ac|kinetic armou?r class)$/i)
  return [eac && `E${eac}`, kac && `K${kac}`].filter(Boolean).join('/')
}
const acOf = (e: Entity) => field(e, /^(ac|armou?r class|armou?r|defen[cs]e|evasion)$/i) || detailOf(e, 'AC') || twoAcs(e) || undefined

/** A combatant made from a page, with HP and AC read from its Details if it has them. */
export function fromEntity(e: Entity): Omit<Combatant, 'id'> {
  // A wounded character ("13 / 20") comes in at 13 of 20, so they can still be healed to 20.
  const { hp, max } = hpPairOf(e)
  return { name: e.name, init: null, hp, maxHp: max, ac: acOf(e), side: e.type === 'pc' ? 'pc' : 'foe', conditions: [], entityId: e.id }
}

/** A planned foe made from a page. */
export function foeFromEntity(e: Entity): EncounterFoe {
  return { id: newId(), name: e.name, count: 1, hp: hpOf(e), ac: acOf(e), side: e.type === 'pc' ? 'pc' : 'foe', entityId: e.id }
}

/**
 * Initiative order: highest first, unrolled at the bottom, ties keep the order they were added. With
 * `foesFirst` (Pathfinder 2e's rule, see src/initiativeRules.ts) a foe goes before an ally, and an
 * ally before a player character, on the same number.
 */
export const initiativeOrder = (cs: Combatant[], foesFirst = false) =>
  [...cs].sort((a, b) => (b.init ?? -Infinity) - (a.init ?? -Infinity) || (foesFirst && a.init !== null ? sideRank(a) - sideRank(b) : 0))
const sideRank = (c: Pick<Combatant, 'side'>) => (c.side === 'foe' ? 0 : c.side === 'ally' ? 1 : 2)

/** Adds combatants to the Lectern; two goblins become "Goblin" and "Goblin 2". */
export function addCombatants(l: LecternState, cs: Omit<Combatant, 'id'>[]) {
  for (const c of cs) {
    let name = c.name
    for (let n = 2; l.combat.combatants.some((x) => x.name === name); n++) name = `${c.name} ${n}`
    l.combat.combatants.push({ ...c, name, id: newId() })
  }
}

/** Everyone in a planned encounter, as combatants ready for initiative. */
export function encounterCombatants(enc: Encounter): Omit<Combatant, 'id'>[] {
  return enc.foes.flatMap((f) =>
    Array.from({ length: Math.min(Math.max(1, f.count), 30) }, () => {
      // Hit point dice are rolled for each one ("2d8+4"); a number is the same for all.
      const hp = f.hpDice ? rollHp(f.hpDice) ?? f.hp ?? null : f.hp ?? null
      return {
      name: f.name,
      init: null,
      hp,
      maxHp: hp,
      ac: f.ac || undefined,
      side: f.side,
      conditions: [],
      entityId: f.entityId,
    }
    }),
  )
}

/** Rolls hit point dice, or nothing if they can't be read. */
function rollHp(dice: string) {
  try {
    return Math.max(1, roll(dice).total)
  } catch {
    return undefined
  }
}

/**
 * Whether everyone in a planned encounter is in the initiative list already and still up (by name,
 * so "Goblin" and "Goblin 2" count as two goblins): pressing "Fight it" again would add a second set.
 */
export function encounterLoaded(l: LecternState | undefined, enc: Encounter) {
  if (!l || !enc.foes.length) return false
  const wanted = new Map<string, number>()
  for (const f of enc.foes) wanted.set(f.name, (wanted.get(f.name) ?? 0) + Math.min(Math.max(1, f.count), 30))
  const numbered = /^(.*) \d+$/
  const have = new Map<string, number>()
  for (const c of l.combat.combatants) {
    // Ones already down don't count: the same foes in a later scene are new ones.
    if (c.defeated) continue
    const base = wanted.has(c.name) ? c.name : (c.name.match(numbered)?.[1] ?? c.name)
    have.set(base, (have.get(base) ?? 0) + 1)
  }
  return [...wanted].every(([name, n]) => (have.get(name) ?? 0) >= n)
}

export const foeCount = (enc: Encounter) => enc.foes.reduce((n, f) => n + Math.max(1, f.count), 0)

/** What the one add box read from a line like "4 goblins hp 7 ac 15". */
export interface FighterLine {
  name: string
  count: number
  /** A number, or dice ("2d6+2") rolled for each one. */
  hp?: string
  ac?: string
  init?: number
  side: 'foe' | 'ally'
}

/** "goblins" → "goblin", "wolves" → "wolf", "harpies" → "harpy", "witches" → "witch": the last word of a name, for several of a kind. */
function singular(word: string) {
  const w = word.toLowerCase()
  // The first letter as it was typed ("Orcs" stays capital).
  const keepCase = (to: string) => word.charAt(0) + to.slice(1)
  if (/^(zombies|pixies|faeries|brownies|sorties|aunties)$/.test(w)) return keepCase(w.slice(0, -1))
  if (/men$/.test(w)) return keepCase(w.replace(/men$/, 'man'))
  if (/(?<!ee)ves$/.test(w) && w.length > 4) return keepCase(w.replace(/ves$/, 'f'))
  if (/[^aeiou]ies$/.test(w)) return keepCase(w.replace(/ies$/, 'y'))
  if (/(x|ch|sh|ss)es$/.test(w)) return keepCase(w.replace(/es$/, ''))
  if (/s$/.test(w) && !/(ss|us|is)$/.test(w)) return keepCase(w.slice(0, -1))
  return word
}

/**
 * Reads one line typed into the add box: "4 goblins hp 7 ac 15", "Ogre HP 59, AC 11, init 8",
 * "goblin x3 hp 2d6", "2 guards ally". A number at the start (or "x3" after the name) is how many;
 * "hp", "ac" and "init" take the word after them; "ally" or "friend" puts them on the party's side.
 * Several of a kind come in singular ("4 goblins" are Goblin, Goblin 2…). Null when there's no name.
 */
export function parseFighters(line: string): FighterLine | null {
  let rest = ` ${line.replace(/[,;]/g, ' ')} `
  const take = (re: RegExp) => {
    const m = rest.match(re)
    if (!m) return undefined
    rest = rest.replace(m[0], ' ')
    return m[1]
  }
  const hp = take(/\s(?:hp|hit\s*points|health)[:=]?\s*(\d*d\d+(?:[+-]\d+)?|\d+)(?=\s)/i)
  const ac = take(/\s(?:ac|armou?r(?:\s*class)?|def(?:ence|ense)?)[:=]?\s*(\d+)(?=\s)/i)
  const init = take(/\s(?:init(?:iative)?)[:=]?\s*(-?\d+)(?=\s)/i)
  const ally = take(/\s(ally|allies|friend|friends|friendly)(?=\s)/i)
  let count = Number(take(/^\s*(\d{1,2})\s*[x×]?(?=\s)/i) ?? take(/\s[x×]\s*(\d{1,2})(?=\s)/i) ?? take(/\s(\d{1,2})\s*[x×](?=\s)/i) ?? 1)
  count = Math.min(Math.max(1, count || 1), 20)
  let name = rest.replace(/\s+/g, ' ').trim()
  if (!name) return null
  if (count > 1) name = name.replace(/\S+$/, singular)
  name = name.charAt(0).toUpperCase() + name.slice(1)
  return { name, count, hp, ac, init: init === undefined ? undefined : Number(init), side: ally ? 'ally' : 'foe' }
}

/** In words, what the add box will add: "4 × Goblin, HP 7, AC 15, initiative to roll". */
export function fighterLineWords(f: FighterLine) {
  return [
    `${f.count > 1 ? `${f.count} × ` : ''}${f.name}${f.side === 'ally' ? ' (on your side)' : ''}`,
    f.hp && `HP ${f.hp}${/d/i.test(f.hp) && f.count > 1 ? ' each, rolled' : ''}`,
    f.ac && `AC ${f.ac}`,
    f.init === undefined ? 'initiative to roll' : `initiative ${f.init}`,
  ]
    .filter(Boolean)
    .join(', ')
}
