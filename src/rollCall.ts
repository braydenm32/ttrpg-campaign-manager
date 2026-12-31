import type { Entity, RollCall } from './db'
import { plainMinus } from './dice'
import { gameOf } from './sheetSetup'
import { firstName } from './firstName'

/**
 * Calling for a roll: the GM asks some or all of the party to roll ("everyone roll Perception,
 * DC 15") and gets everyone's results in one list. Typed as a line, it reads like
 * "@all roll perception 15", "@Wren @Silas stealth dc 12 secret" or "@all d20+2 strength". The die
 * and which way is good follow the campaign's game: "@all roll spot hidden 50" in Call of Cthulhu is
 * a d100 that passes on 50 or under.
 */

export interface ParsedCall {
  /** Character page ids; empty means the whole party. */
  to: string[]
  label: string
  dice: string
  dc?: number
  way?: RollCall['way']
  secret: boolean
  /** Names after @ that matched no one in the party. */
  unknown: string[]
}

const DICE = /^(?:\d*d(?:\d+|%|f)!?(?:k[hl]\d+)?(?:(?:>=|<=|>|<)\d+)?|duality)(?:[+-](?:\d*d)?\d+)*$/i
/**
 * Dice that come to one number, with what to beat written on them: "d100<=45", "d20>14", and the best
 * or worst of several, "2d20kh1>=15" (review-secrets N3). Anything added after it is kept: "d20>=15+2".
 */
const AIMED = /^(?:1?(d(?:\d+|%)!?)|(\d+d\d+!?k[hl]1))(<=|>=|<|>)(\d+)((?:[+-]\d+)*)$/i
const EVERYONE = ['all', 'everyone', 'party', 'everybody', 'table']
const SECRET = ['secret', 'secretly', 'hidden', 'private', 'quietly']
const FILLER = ['roll', 'rolls', 'a', 'an', 'for', 'check', 'save', 'saving', 'throw', 'please', 'make', 'me', 'give', 'the', 'vs', 'against', 'with']

/** The die a call asks for when none is named: the game's own. */
export function callDie(system?: string) {
  const game = gameOf(system)
  if (game === 'coc') return 'd100'
  if (game === 'daggerheart') return 'duality'
  if (game === 'vampire') return '4d10>=6'
  if (game === 'blades') return 'd6'
  if (game === 'cyberpunk') return 'd10'
  return 'd20'
}

/**
 * How a call's dice are read. A number written on a single die is the call's number, never part of
 * its dice, so players are only told it when the GM says so ("d100<=45" is a d100, 45 or under), and so
 * is one on dice that keep a single result ("2d20kh1>=15"). On a pool the number is how each die is
 * counted ("6d6>=5"), so it stays in the dice: the panel says players see it (`countedDice`). In
 * Call of Cthulhu a d100 is always rolled under. Where the number on a sheet isn't added to the dice
 * (a skill to roll under, dots that are more dice in Vampire and Blades), no bonus is.
 */
export function readCallDice(typed: string, dc: number | undefined, system?: string): Pick<RollCall, 'dice' | 'dc' | 'way'> {
  const dice = typed.trim().toLowerCase().replace(/\s+/g, '') || callDie(system)
  const game = gameOf(system)
  const aimed = dice.match(AIMED)
  if (aimed) {
    const [, one, kept, op, n, more] = aimed
    // (over 14 is 15 or more; under 45 is 44 or less)
    const goal = op === '>' ? Number(n) + 1 : op === '<' ? Number(n) - 1 : Number(n)
    return { dice: `${one ?? kept}${more}`, dc: dc ?? goal, way: op.startsWith('<') ? 'under' : undefined }
  }
  if (game === 'coc' && /^1?d(100|%)$/.test(dice)) return { dice, dc, way: 'under' }
  if (/[<>]/.test(dice) || game === 'vampire' || game === 'blades') return { dice, dc, way: 'asIs' }
  return { dice, dc, way: undefined }
}

/** Dice that still carry a number after readCallDice: a pool, whose number players see as they roll it. The game's own pool needs no telling. */
export const countedDice = (dice: string, system?: string) => /[<>]/.test(dice) && gameOf(system) !== 'vampire'

/** Reads a typed call. Returns null when there's nothing to roll for. */
export function parseCall(line: string, party: Entity[], system?: string): ParsedCall | null {
  const words = line
    // "d100 <= 45" is one thing, and so is "2d20kh1 >= 15".
    .replace(/(d(?:\d+|%)!?(?:k[hl]\d+)?)\s*([<>]=?)\s*(?=\d)/gi, '$1$2')
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/^[-–—]+/, '').replace(/[,.;!?]+$/, ''))
    .filter(Boolean)
  if (!words.length) return null
  const to = new Set<string>()
  const unknown: string[] = []
  let dice = ''
  let dc: number | undefined
  let secret = false
  const label: string[] = []
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    const lower = w.toLowerCase()
    if (w.startsWith('@')) {
      const name = lower.slice(1)
      if (!name || EVERYONE.includes(name)) continue
      const who = party.find((e) => e.name.toLowerCase() === name || e.name.toLowerCase().split(/\s+/)[0] === name || firstName(e.name).toLowerCase() === name)
      if (who) to.add(who.id)
      else unknown.push(w.slice(1))
    } else if (lower === 'dc' && /^\d+$/.test(words[i + 1] ?? '')) {
      dc = Number(words[++i])
    } else if (/^dc\d+$/.test(lower)) {
      dc = Number(lower.slice(2))
    } else if (DICE.test(lower)) {
      dice = lower
    } else if (/^\d+$/.test(lower)) {
      dc = Number(lower)
    } else if (SECRET.includes(lower) && !(lower === 'hidden' && /^spot$/i.test(words[i - 1] ?? ''))) {
      // ("Spot Hidden" is a skill, not a secret.)
      secret = true
    } else if (!FILLER.includes(lower)) {
      label.push(w)
    }
  }
  const name = label.join(' ')
  if (!name && !dice) return null
  return { to: [...to], label: name ? name.charAt(0).toUpperCase() + name.slice(1) : 'Roll', ...readCallDice(dice, dc, system), secret, unknown }
}

const ABILITY_NAMES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma']

/**
 * A character's bonus for a roll, read from their details: a detail named like the roll
 * ("Perception: +5", "Stealth +7", "Wisdom 14 (+2)"). Passive scores don't count.
 */
export function bonusFor(e: Entity | undefined, label: string) {
  if (!e) return 0
  const want = label.trim().toLowerCase()
  if (!want) return 0
  const fields = e.fields.filter((f) => !/passive/i.test(f.key))
  // A detail whose name is the start of the roll's word counts only as a whole word ("Stealth" for
  // "stealth check") or as an ability's short name for the ability itself ("Dex" for "dexterity").
  // Any start used to do, and "INT" answered a call for Intimidation (CODE-9).
  const shortFor = (key: string) => (ABILITY_NAMES.includes(want) || !/[a-z]/.test(want[key.length] ?? '')) && want.startsWith(key)
  const f =
    fields.find((x) => x.key.trim().toLowerCase() === want) ??
    fields.find((x) => x.key.trim().toLowerCase().startsWith(want) || (!!x.key.trim() && shortFor(x.key.trim().toLowerCase())))
  if (!f) return 0
  const value = plainMinus(f.value)
  const m = value.match(/\(\s*([+-]\s*\d+)\s*\)/) ?? value.match(/[+-]\s*\d+/) ?? value.match(/^\s*(\d{1,2})\s*$/)
  if (!m) return 0
  const n = Number((m[1] ?? m[0]).replace(/\s/g, ''))
  const signed = /^[+-]/.test((m[1] ?? m[0]).trim())
  // Dex for initiative (Shadowdark's d20 + Dex, src/initiativeRules.ts): a bare 3 to 20 is the score, and its modifier is the bonus.
  if (!signed && /^dex(terity)?$/.test(want) && n >= 3 && n <= 20) return Math.floor((n - 10) / 2)
  // A bare number of 10 or more is a score (Wisdom 14), not a bonus.
  return signed || n < 10 ? n : 0
}

/** Dice with a bonus added: "d20" and 5 make "d20+5". */
export function withBonus(dice: string, bonus: number) {
  return bonus ? `${dice}${bonus > 0 ? '+' : ''}${bonus}` : dice
}

/** A character's bonus for a call: none where the game doesn't add one (see readCallDice). */
export const callBonus = (e: Entity | undefined, call: Pick<RollCall, 'label' | 'way'>) => (call.way ? 0 : bonusFor(e, call.label))

/** What to roll for a call. A d100 under a number we know is rolled as such, so it reads in the game's words ("Hard success"). */
export const callExpr = (call: Pick<RollCall, 'dice' | 'dc' | 'way'>, bonus = 0) => (call.way === 'under' && call.dc !== undefined && /^1?d(100|%)$/.test(call.dice) ? `d100<=${call.dc}` : withBonus(call.dice, bonus))

/** Whether a result passes the call's number (undefined when there is none): high enough, or low enough for a roll under. */
export const passes = (call: Pick<RollCall, 'dc' | 'way'>, total: number) => (call.dc === undefined ? undefined : call.way === 'under' ? total <= call.dc : total >= call.dc)

/** The number to reach, in words: "DC 15", or "50 or under". */
export const goalWords = (call: Pick<RollCall, 'dc' | 'way'>) => (call.dc === undefined ? '' : call.way === 'under' ? `${call.dc} or under` : `DC ${call.dc}`)
