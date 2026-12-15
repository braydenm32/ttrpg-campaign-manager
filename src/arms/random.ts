/** “Surprise me”: a coat of arms by chance that keeps the classic rules, the same one for the same seed. */
import { adviceFor } from './advice'
import { CHARGES } from './charges'
import { DIVISIONS, EDGE, LINED_DIVISIONS, ORDINARIES, ORDINARY, PATTERNS, tinctureOf, type Arms, type Class, type Field, type Line, type Paint, type ShieldId, type Tincture } from './model'

/** A stream of numbers from 0 up to 1 that is the same every time for the same words. */
export function seeded(seed: string): () => number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  return () => {
    h = (h + 0x6d2b79f5) | 0
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const METALS: Tincture[] = ['or', 'argent']
const COLOURS: Tincture[] = ['gules', 'azure', 'sable', 'vert', 'purpure']
// Red, blue and black were far the commonest colours; purple was rare.
const COLOUR_ODDS = [30, 26, 22, 14, 4]

function attempt(rnd: () => number, shield: ShieldId): Arms {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)]
  const weighted = <T>(list: readonly T[], odds: number[]): T => {
    let roll = rnd() * odds.reduce((a, b) => a + b, 0)
    for (let i = 0; i < list.length; i++) if ((roll -= odds[i]) < 0) return list[i]
    return list[list.length - 1]
  }
  const chance = (p: number) => rnd() < p
  const metal = () => (chance(0.04) ? 'ermine' : pick(METALS))
  const colour = () => weighted(COLOURS, COLOUR_ODDS)
  const line = (): Line | undefined => (chance(0.14) ? pick(['wavy', 'embattled', 'indented', 'engrailed'] as const) : undefined)
  const charges = CHARGES.filter((c) => c.art || c.postures?.length)
  const anyCharge = () => (chance(0.3) ? pick(charges.filter((c) => c.group === 'shapes' || c.group === 'sky')) : pick(charges.filter((c) => c.group !== 'shapes'))).id
  // Strewn over a field, or small on a chief: plain shapes, and the few others heralds have always strewn.
  const smallCharge = () => pick(charges.filter((c) => c.group === 'shapes' || STREWN.includes(c.id))).id

  let field: Field
  const roll = rnd()
  if (roll < 0.58) field = { kind: 'plain', t: chance(0.45) ? metal() : colour() }
  else if (roll < 0.82) {
    const division = pick(DIVISIONS)
    const l = LINED_DIVISIONS.includes(division) ? line() : undefined
    const first = chance(0.5)
    field = { kind: 'per', division, t: first ? metal() : colour(), t2: first ? colour() : metal(), ...(l ? { line: l } : {}) }
  } else if (roll < 0.95) field = { kind: 'varied', pattern: pick(PATTERNS), t: metal(), t2: colour() }
  else {
    const t = chance(0.5) ? metal() : colour()
    field = { kind: 'plain', t, semy: { what: smallCharge(), t: tinctureOf(t).cls === 'metal' ? colour() : pick(METALS) } }
  }
  const ground: Class = field.kind === 'plain' ? tinctureOf(field.t).cls : 'neutral'
  const used = new Set<Tincture>([field.t, ...(field.t2 ? [field.t2] : []), ...(field.semy ? [field.semy.t] : [])])
  /** A tincture that shows on the field. */
  const over = (): Paint => {
    if (field.kind === 'per' && chance(0.6)) return 'counterchanged'
    const free = (list: Tincture[]) => list.filter((t) => !used.has(t))
    let t: Tincture
    if (ground === 'metal') t = weighted(COLOURS, COLOUR_ODDS.map((o, i) => (used.has(COLOURS[i]) ? 0.01 : o)))
    else if (ground === 'colour') t = free(METALS)[0] ? pick(free(METALS)) : 'or'
    // On a field of a metal and a colour nothing shows on both, so a strong colour that the field hasn't got.
    else t = free(['gules', 'sable', 'azure'])[0] ?? 'gules'
    used.add(t)
    return t
  }
  /** A tincture that shows on another. */
  const upon = (t: Paint): Tincture => {
    const cls = t === 'counterchanged' ? 'neutral' : tinctureOf(t).cls
    const pool = (cls === 'metal' ? COLOURS : cls === 'colour' ? METALS : COLOURS).filter((x) => x !== t && !(t === 'counterchanged' && used.has(x)))
    return pool.length ? pick(pool) : 'sable'
  }

  const arms: Arms = { v: 1, shield, field }
  const busy = field.kind === 'varied' || !!field.semy
  const kind = rnd()
  if (kind < (busy ? 0.3 : 0.34)) {
    const what = weighted(ORDINARIES, [10, 16, 14, 3, 18, 12, 8, 4, 3])
    const info = ORDINARY[what]
    const t = over()
    const several = info.small && chance(0.15)
    const l = info.lined ? line() : undefined
    arms.main = { what, n: several ? pick([2, 3]) : 1, t, ...(l ? { line: l } : {}) }
    if (!several && t !== 'counterchanged' && chance(0.22)) arms.main.on = { what: smallCharge(), n: pick(info.on.filter((n) => n <= 3)), t: upon(t) }
    if (!several && !busy && chance(0.38)) arms.around = { what: anyCharge(), n: pick(info.around.filter((n) => n <= 4)), t: over() }
  } else if (kind < (busy ? 0.55 : 0.93)) {
    const what = anyCharge()
    const n = busy ? 1 : weighted([1, 2, 3, 5, 6], [62, 6, 26, 3, 3])
    arms.main = { what, n, t: over() }
    if (n === 1 && !busy && chance(0.12)) arms.around = { what: smallCharge(), n: 3, t: over() }
    else if (!busy && chance(0.1)) arms.around = { what: smallCharge(), n: pick([1, 3]), t: over(), chief: true }
  }
  if (arms.around && arms.around.what === arms.main?.what) delete arms.around
  if (!arms.around && chance(arms.main ? 0.2 : 0.5)) {
    const what = weighted(['chief', 'bordure', 'base', 'canton'] as const, [55, 30, 8, 7])
    const pool = (ground === 'metal' ? COLOURS : ground === 'colour' ? METALS : [...METALS, ...COLOURS]).filter((t) => !used.has(t))
    const t = pool.length ? pick(pool) : ground === 'colour' ? 'argent' : 'gules'
    const l = EDGE[what].lined ? line() : undefined
    arms.edge = [{ what, t, ...(l ? { line: l } : {}), ...(what === 'chief' && chance(0.4) ? { on: { what: smallCharge(), n: pick([1, 3]), t: upon(t) } } : {}) }]
  }
  return arms
}

const STREWN = ['mullet', 'mullet-six', 'estoile', 'crescent', 'sun', 'compass-star', 'rose', 'fleur-de-lys', 'trefoil', 'quatrefoil', 'cinquefoil', 'oak-leaf', 'acorn', 'garb', 'bee', 'escallop', 'martlet', 'flame']

/** A coat of arms by chance for a seed (a faction's name, say), keeping the shield's shape. */
export function surprise(seed: string, shield: ShieldId = 'heater'): Arms {
  const rnd = seeded(seed)
  let arms = attempt(rnd, shield)
  for (let i = 0; i < 40 && adviceFor(arms).length; i++) arms = attempt(rnd, shield)
  return arms
}
