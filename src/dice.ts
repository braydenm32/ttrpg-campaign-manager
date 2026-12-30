/**
 * The app's one dice roller, for every game. It reads things like:
 *  - "d20", "2d6+3", "d%" (a d100) and plain numbers, joined with + and -
 *  - "4d6kh3" keep the highest 3, "2d20kl1" keep the lowest (disadvantage)
 *  - "3d6!" exploding dice: a die that shows its highest face rolls again and adds
 *  - "6d10>=6" a dice pool: counts the dice that show 6 or more (also >, <= and <)
 *  - "d100<=45" one percentile die under a skill: says Extreme, Hard, Regular or Fail
 *  - "4dF" Fate dice: each one is -1, 0 or +1
 *  - "duality" Daggerheart's Hope and Fear dice (2d12), and "duality+d6+2" with advantage
 * The result says in words what it means where a game has words for it ("3 successes",
 * "with Hope"), so the same roll reads the same on the Lectern, a player's phone and the TV.
 */

export interface Roll {
  expr: string
  total: number
  /** Human-readable breakdown, e.g. "2d6 [3, 5] + 3". Dropped dice are written ~~like this~~. */
  detail: string
  /** A natural 20 or 1 on a single d20, a Daggerheart critical, or a percentile crit or fumble, for highlighting. */
  crit?: 'high' | 'low'
  /** What the roll means in words, when the dice say more than a total: "3 successes", "with Hope", "Hard success". */
  outcome?: string
  /** Typed in from real dice rolled at the table, not rolled by the app. */
  typed?: boolean
}

/** A fair random integer from 1 to sides. */
export function rollDie(sides: number) {
  const buf = new Uint32Array(1)
  const limit = Math.floor(0x100000000 / sides) * sides
  do crypto.getRandomValues(buf)
  while (buf[0] >= limit)
  return (buf[0] % sides) + 1
}

/** Count, sides (or F), exploding, keep, and a target for a pool. */
const TERM = /^(\d*)d(\d+|%|f)(!)?(?:(kh|kl)(\d+))?(?:(>=|>|<=|<)(\d+))?$/
const NUMBER = /^\d+$/
const DUALITY = /^(duality|hope|hopefear|dh)$/
/** Extra dice an exploding roll may add, so "d1!"-like loops and huge chains stop. */
const MAX_EXPLOSIONS = 100

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${Math.abs(n) === 1 ? one : many}`

const passes = (value: number, op: string, target: number) => (op === '>=' ? value >= target : op === '>' ? value > target : op === '<=' ? value <= target : value < target)

/** A natural 20 or 1 on a d20 said in words, where a roll has no other word for it: its total alone would only change colour. */
export const naturalWord = (r: { crit?: 'high' | 'low'; outcome?: string }) => (r.outcome || !r.crit ? undefined : r.crit === 'high' ? 'Natural 20' : 'Natural 1')

/** One percentile roll under a skill, in Call of Cthulhu's words. */
function percentile(rolled: number, skill: number): { outcome: string; crit?: Roll['crit'] } {
  if (rolled === 1) return { outcome: 'Critical success', crit: 'high' }
  if (rolled === 100 || (skill < 50 && rolled >= 96)) return { outcome: 'Fumble', crit: 'low' }
  if (rolled <= Math.floor(skill / 5)) return { outcome: 'Extreme success' }
  if (rolled <= Math.floor(skill / 2)) return { outcome: 'Hard success' }
  if (rolled <= skill) return { outcome: 'Regular success' }
  return { outcome: 'Fail' }
}

export function roll(input: string): Roll {
  const expr = plainMinus(input).toLowerCase().replace(/\s+/g, '')
  if (!expr) throw new Error('Type something to roll, like 2d6+3')
  const parts = expr.match(/[+-]?[^+-]+/g)
  if (!parts || parts.join('') !== expr) throw new Error(`Couldn’t read “${input}”`)
  let total = 0
  let crit: Roll['crit']
  let successes: number | undefined
  const outcomes: string[] = []
  const detail: string[] = []
  let dice = 0
  let explosions = 0
  for (const [i, part] of parts.entries()) {
    const sign = part.startsWith('-') ? -1 : 1
    const body = part.replace(/^[+-]/, '')
    const op = i === 0 ? (sign < 0 ? '-' : '') : sign < 0 ? ' - ' : ' + '
    if (NUMBER.test(body)) {
      total += sign * Number(body)
      detail.push(op + body)
      continue
    }
    if (DUALITY.test(body)) {
      // Daggerheart: a Hope die and a Fear die, added. The higher one says which; doubles are a critical success.
      if (sign < 0) throw new Error('Hope and Fear dice can’t be taken away')
      const hope = rollDie(12)
      const fear = rollDie(12)
      dice += 2
      total += hope + fear
      detail.push(`${op}Hope ${hope}, Fear ${fear}`)
      if (hope === fear) {
        outcomes.push('Critical success')
        crit = 'high'
      } else outcomes.push(hope > fear ? 'with Hope' : 'with Fear')
      continue
    }
    const m = body.match(TERM)
    if (!m) throw new Error(`Couldn’t read “${body}”. Try something like 2d6+3`)
    const [, n, s, bang, keepHow, keepN, cmp, target] = m
    const count = n ? Number(n) : 1
    const fudge = s === 'f'
    const sides = fudge ? 3 : s === '%' ? 100 : Number(s)
    if (count < 1 || count > 100) throw new Error('Roll between 1 and 100 dice at a time')
    if (!fudge && (sides < 2 || sides > 1000)) throw new Error('Dice need between 2 and 1000 sides')
    if (fudge && (bang || keepHow || cmp)) throw new Error('Fate dice (dF) are just added up')
    dice += count
    if (dice > 200) throw new Error('That’s a lot of dice. Roll up to 200 at a time')
    // Each die as rolled; an exploding die keeps rolling while it shows its top face.
    const rolls: { value: number; exploded: boolean }[] = []
    for (let j = 0; j < count; j++) {
      if (fudge) {
        rolls.push({ value: rollDie(3) - 2, exploded: false })
        continue
      }
      let value = rollDie(sides)
      let exploded = false
      while (bang && value % sides === 0 && value > 0 && explosions < MAX_EXPLOSIONS) {
        explosions++
        exploded = true
        value += rollDie(sides)
      }
      rolls.push({ value, exploded })
    }
    let kept = rolls.map((_, j) => j)
    if (keepHow) {
      const keep = Math.min(Number(keepN), count)
      kept = kept.sort((a, b) => (keepHow === 'kh' ? rolls[b].value - rolls[a].value : rolls[a].value - rolls[b].value)).slice(0, keep)
    }
    const keptSet = new Set(kept)
    const face = (r: { value: number; exploded: boolean }) => (fudge ? (r.value > 0 ? '+' : r.value < 0 ? '−' : '0') : `${r.value}${r.exploded ? '!' : ''}`)
    if (cmp) {
      // A pool: count the kept dice that pass, instead of adding them.
      const goal = Number(target)
      // One percentile die under a skill reads in Call of Cthulhu's words.
      if (count === 1 && sides === 100 && cmp === '<=' && !bang) {
        const r = percentile(rolls[0].value, goal)
        outcomes.push(r.outcome)
        crit = r.crit ?? crit
        total += sign * rolls[0].value
        detail.push(`${op}${body} [${rolls[0].value}]`)
        continue
      }
      const hits = rolls.filter((r, j) => keptSet.has(j) && passes(r.value, cmp, goal)).length
      successes = (successes ?? 0) + sign * hits
      total += sign * hits
      const shown = rolls.map((r, j) => (!keptSet.has(j) ? `~~${r.value}~~` : passes(r.value, cmp, goal) ? `${face(r)}✓` : face(r))).join(', ')
      detail.push(`${op}${body} [${shown}]`)
      continue
    }
    const sum = rolls.reduce((t, r, j) => (keptSet.has(j) ? t + r.value : t), 0)
    total += sign * sum
    const shown = rolls.map((r, j) => (keptSet.has(j) ? face(r) : `~~${r.value}~~`)).join(', ')
    detail.push(`${op}${fudge ? body.replace('df', 'dF') : body} [${shown}]`)
    if (sides === 20 && kept.length === 1 && !bang) {
      const nat = rolls[kept[0]].value
      if (nat === 20) crit = 'high'
      else if (nat === 1) crit = 'low'
    }
  }
  if (successes !== undefined) outcomes.unshift(plural(total, 'success', 'successes'))
  const outcome = outcomes.join(', ') || undefined
  return { expr: input.trim(), total, detail: detail.join('') + (outcome ? ` · ${outcome}` : ''), crit, outcome }
}

/**
 * What a roll is, in words, for its label: "2d20kh1" is "d20 with advantage", "duality+d6" is
 * "Hope and Fear with advantage". Anything else stays as written.
 */
export function rollName(expr: string) {
  const e = expr.trim().toLowerCase().replace(/\s+/g, '')
  const adv = e.match(/^2d20k(h|l)1([+-]\d+)?$/)
  if (adv) return `d20${adv[2] ? ` ${adv[2]}` : ''} with ${adv[1] === 'h' ? 'advantage' : 'disadvantage'}`
  const dual = e.match(/^(?:duality|hope|hopefear|dh)(?:([+-])d6)?([+-]\d+)?$/)
  if (dual) return `Hope and Fear${dual[2] ? ` ${dual[2]}` : ''}${dual[1] ? ` with ${dual[1] === '+' ? 'advantage' : 'disadvantage'}` : ''}`
  return expr.trim()
}

/** A result typed in from real dice: the total as the player read it, marked as typed in. */
export function typedRoll(total: number, what = ''): Roll {
  const name = what.trim()
  return { expr: name || 'Real dice', total, detail: 'typed in from real dice', typed: true }
}

/** A typed minus sign ("−1", from a phone or a pasted sheet) or a dash read as the plain "-" (PLAY-8). */
export const plainMinus = (text: string) => text.replace(/[\u2212\u2012\u2013\u2014\ufe63\uff0d]/g, '-')

/** Turns "+2", "2", "-1" or "Dex +3" into a number, or 0 if there isn't one. */
export function modifierFrom(text: string | undefined) {
  const m = text === undefined ? undefined : plainMinus(text).match(/[+-]?\s*\d+/)
  return m ? Number(m[0].replace(/\s/g, '')) : 0
}

/** A quick button on a dice roller: what it says, what it rolls, and (for a hover) what that means. */
export interface QuickDie {
  label: string
  expr: string
  title?: string
}

const PLAIN = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'].map((d) => ({ label: d, expr: d }))

/** The quick buttons for a game: the dice it uses most, with its own rolls (Hope and Fear, pools) first. */
export function quickDice(system = ''): QuickDie[] {
  const s = system.toLowerCase()
  if (s.includes('daggerheart'))
    return [
      { label: 'Hope and Fear', expr: 'duality', title: 'Daggerheart’s two d12s: the higher says Hope or Fear, doubles are a critical success' },
      { label: 'With advantage', expr: 'duality+d6', title: 'Hope and Fear, plus a d6' },
      { label: 'With disadvantage', expr: 'duality-d6', title: 'Hope and Fear, minus a d6' },
      ...PLAIN,
    ]
  if (s.includes('cthulhu'))
    return [
      { label: 'd100', expr: 'd100', title: 'Percentile dice. Type “d100<=45” to roll under a skill of 45' },
      ...PLAIN.filter((d) => d.label !== 'd12'),
      { label: 'd3', expr: 'd3' },
    ]
  if (s.includes('vampire'))
    return [
      { label: 'Pool of 4', expr: '4d10>=6', title: 'Four d10s, counting each 6 or more as a success' },
      { label: 'Pool of 6', expr: '6d10>=6', title: 'Six d10s, counting each 6 or more as a success' },
      { label: 'd10', expr: 'd10' },
    ]
  if (s.includes('blades'))
    return [
      { label: '1d', expr: 'd6', title: 'One d6' },
      { label: '2d', expr: '2d6kh1', title: 'Two d6s, keep the highest' },
      { label: '3d', expr: '3d6kh1', title: 'Three d6s, keep the highest' },
      { label: '4d', expr: '4d6kh1', title: 'Four d6s, keep the highest' },
      { label: '0d', expr: '2d6kl1', title: 'No dice: roll two d6s and keep the lowest' },
    ]
  if (s.includes('cyberpunk'))
    return [
      { label: 'd10', expr: 'd10' },
      { label: 'd10, exploding', expr: 'd10!', title: 'A 10 rolls again and adds' },
      { label: 'd6', expr: 'd6' },
      { label: '2d6', expr: '2d6' },
    ]
  return [
    ...PLAIN,
    { label: 'd100', expr: 'd100' },
    { label: 'Advantage', expr: '2d20kh1', title: 'Roll two d20s and keep the higher' },
    { label: 'Disadvantage', expr: '2d20kl1', title: 'Roll two d20s and keep the lower' },
  ]
}

const ABILITY = /^(str|dex|con|int|wis|cha|strength|dexterity|constitution|intelligence|wisdom|charisma)$/

/** An example for the "type dice" box, in the game's own dice. */
export function diceExample(system = '') {
  const s = system.toLowerCase()
  if (s.includes('daggerheart')) return 'e.g. duality+3, 2d8+2'
  if (s.includes('cthulhu')) return 'e.g. d100<=45, 1d6+1'
  if (s.includes('vampire')) return 'e.g. 7d10>=6'
  if (s.includes('blades')) return 'e.g. 3d6kh1'
  return 'e.g. 2d6+3, 4d6kh3, 6d6>=5'
}

/**
 * The roll for a stat on a character sheet, in the game's own dice: "Stealth +5" is d20+5, "Agility +2"
 * in Daggerheart is Hope and Fear +2, "Spot Hidden 45" in Call of Cthulhu is d100 under 45. Undefined
 * when the detail isn't a number you roll with (a name, a list, hit points).
 */
export function statRoll(key: string, value: string, system = ''): string | undefined {
  const k = key.trim().toLowerCase()
  const v = plainMinus(value).trim()
  if (!k || !v || v.length > 24) return
  // Numbers you keep track of, not roll with.
  if (/^(hp|hit points|health|max|ac|armou?r|level|lvl|xp|exp|gold|gp|speed|age|height|weight|passive|stress|hope|fear|evasion|thresholds?|sanity|luck points|mp|magic points|init(iative)?\s*order|proficiency|prof)\b/.test(k)) {
    if (!/^init/.test(k)) return
  }
  const s = system.toLowerCase()
  // "Wisdom 14 (+2)": the bracketed bonus; else a signed number; else a bare number.
  const bracket = v.match(/\(\s*([+-]\s*\d+)\s*\)/)
  const signed = v.match(/^[+-]\s*\d+$/) ?? v.match(/^[^\d+-]*([+-]\s*\d+)\s*$/)
  const bare = v.match(/^(\d{1,3})%?$/)
  const n = (x: string) => Number(x.replace(/\s/g, ''))
  if (s.includes('cthulhu')) {
    // Skills and characteristics are both rolled under on a d100.
    return bare && n(bare[1]) > 0 && n(bare[1]) <= 100 ? `d100<=${n(bare[1])}` : undefined
  }
  const bonus = bracket ? n(bracket[1]) : signed ? n(signed[1] ?? signed[0]) : undefined
  const mod = (b: number) => (b ? `${b > 0 ? '+' : ''}${b}` : '')
  if (s.includes('daggerheart')) {
    if (bonus !== undefined) return `duality${mod(bonus)}`
    if (bare && n(bare[1]) <= 6) return `duality+${n(bare[1])}`
    return
  }
  if (s.includes('vampire') || s.includes('blades')) {
    // A rating is a number of dice.
    const dots = bare ? n(bare[1]) : (v.match(/●/g)?.length ?? 0)
    if (dots < 1 || dots > 10) return
    return s.includes('vampire') ? `${dots}d10>=6` : `${dots}d6kh1`
  }
  if (bonus !== undefined) return `d20${mod(bonus)}`
  // An ability score on its own ("Dex 14"): its modifier.
  if (bare && ABILITY.test(k) && n(bare[1]) <= 30) return `d20${mod(Math.floor((n(bare[1]) - 10) / 2))}`
  // A bare small number is a bonus too (Stealth 5); 10 or more is a score (Wisdom 14), with no bonus to read.
  if (bare && n(bare[1]) < 10) return `d20+${n(bare[1])}`
  return
}
