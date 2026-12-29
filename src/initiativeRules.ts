import type { Entity, LecternState } from './db'
import { rollDie } from './dice'
import { bonusFor } from './rollCall'
import { fieldOf } from './encounters'
import { gameOf } from './sheetSetup'

/**
 * How each game decides who acts when, for the Lectern's Initiative list. The campaign's game picks
 * the way; the GM can switch a fight to another (kept on the fight as `combat.rule`, so every screen
 * that shows the turn order, the players' phones and the battle map too, orders it the same).
 *
 *  - roll: each fighter rolls a die plus a bonus from their page (D&D's d20 + Initiative, Pathfinder's
 *    d20 + Perception, Cyberpunk's d10 + REF); highest goes first.
 *  - stat: no roll, the number is a stat on the page (Call of Cthulhu: highest DEX goes first).
 *  - free: no numbers; the table decides who goes next (Blades in the Dark, Vampire).
 *  - spotlight: Daggerheart: no numbers or rounds; the GM gives the spotlight to whoever acts, and
 *    takes it for the GM's turn.
 */
export type InitHow = 'roll' | 'stat' | 'free' | 'spotlight'

export interface InitRule {
  id: string
  label: string
  how: InitHow
  /** roll: the die's sides. */
  die?: number
  /** Where the bonus (roll) or the number (stat) comes from on a fighter's page, by detail name, the first found. */
  from?: RegExp
  /** The words for that, short: "Perception". */
  fromWord?: string
  /** On a tie, the foes go before the player characters (Pathfinder 2e and Starfinder 2e). */
  foesWinTies?: boolean
  /** One line on how it works, under the switch. */
  note: string
}

export const INIT_RULES: InitRule[] = [
  { id: 'd20', label: 'd20 + Initiative', how: 'roll', die: 20, from: /^(init|initiative)/i, fromWord: 'Initiative', note: 'Everyone rolls a d20 and adds their Initiative; highest goes first.' },
  {
    id: 'd20-dex',
    label: 'd20 + Dex',
    how: 'roll',
    die: 20,
    from: /^(init|initiative|dex|dexterity)\b/i,
    fromWord: 'Dex',
    note: 'Everyone rolls a d20 and adds their Dexterity modifier; highest goes first. (Shadowdark: then carry on round the table from the highest.)',
  },
  {
    id: 'perception',
    label: 'd20 + Perception',
    how: 'roll',
    die: 20,
    from: /^(perception|perc|initiative|init)\b/i,
    fromWord: 'Perception',
    foesWinTies: true,
    note: 'Everyone rolls Perception (or the skill the situation calls for); highest goes first, and foes win ties.',
  },
  { id: 'd10-ref', label: 'd10 + REF', how: 'roll', die: 10, from: /^(init|initiative|ref|reflexes)\b/i, fromWord: 'REF', note: 'Everyone rolls a d10 and adds their REF; highest goes first.' },
  {
    id: 'dex-order',
    label: 'Highest DEX first',
    how: 'stat',
    from: /^(dex|dexterity)\b/i,
    fromWord: 'DEX',
    note: 'No roll: the highest DEX acts first. Someone with a readied firearm acts as if their DEX were 50 higher.',
  },
  { id: 'spotlight', label: 'Spotlight', how: 'spotlight', note: 'No initiative: players act in any order. Give the spotlight to whoever acts; take it with GM’s turn when the foes act.' },
  { id: 'free', label: 'Free order', how: 'free', note: 'No initiative: the table decides who goes next. Pass the turn to whoever acts.' },
]

/** Each game's own way. A game not listed rolls d20 + Initiative. */
const BY_GAME: Record<string, string> = {
  dnd: 'd20',
  pf1: 'd20',
  sf1: 'd20',
  pf2: 'perception',
  shadowdark: 'd20-dex',
  cyberpunk: 'd10-ref',
  coc: 'dex-order',
  daggerheart: 'spotlight',
  blades: 'free',
  vampire: 'free',
}

export const ruleById = (id: string | undefined) => INIT_RULES.find((r) => r.id === id)

/** The game's own way of doing initiative. */
export const gameRule = (system: string | undefined) => ruleById(BY_GAME[gameOf(system)] ?? 'd20') ?? INIT_RULES[0]

/** The way this fight is run: the one the GM picked for it, else the game's own. */
export const fightRule = (combat: Pick<LecternState['combat'], 'rule'>, system: string | undefined) => ruleById(combat.rule) ?? gameRule(system)

/** Whether a rule numbers the fighters at all (spotlight and free order don't). */
export const numbered = (r: InitRule) => r.how === 'roll' || r.how === 'stat'

/** A fighter's bonus (roll) or number (stat) from their page, for this rule. */
export function initFrom(rule: InitRule, e: Entity | undefined): number | undefined {
  if (!e || !rule.from) return rule.how === 'roll' ? 0 : undefined
  const v = fieldOf(e, rule.from)
  if (rule.how === 'stat') {
    const n = v?.match(/\d+/)?.[0]
    return n === undefined ? undefined : Number(n)
  }
  // The same sum the players' phones use for the roll ("Dex 14" is a score, +2).
  return bonusFor(e, rule.fromWord ?? 'Initiative')
}

/** A fighter's initiative by this rule: a roll plus their bonus, or their stat. Nothing for the rules without numbers. */
export function initFor(rule: InitRule, e: Entity | undefined): number | null {
  if (rule.how === 'roll') return rollDie(rule.die ?? 20) + (initFrom(rule, e) ?? 0)
  if (rule.how === 'stat') return initFrom(rule, e) ?? null
  return null
}

/** The bonus shown on the roll button ("d20 +3"). */
export const rollWords = (rule: InitRule, bonus: number) => `d${rule.die ?? 20}${bonus ? ` ${bonus > 0 ? '+' : ''}${bonus}` : ''}`

/**
 * For initiativeOrder: whether foes go before player characters on a tie in this fight, by the rule
 * kept on it or else the game's own. Every screen that orders a fight asks this with the game, so the
 * Lectern, Next turn, the battle map and the players' phones agree.
 */
export const foesWinTies = (combat: Pick<LecternState['combat'], 'rule'> | undefined, system?: string) => !!fightRule(combat ?? {}, system).foesWinTies
