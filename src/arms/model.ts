/**
 * A coat of arms as the app keeps it: what is on the shield in words a herald would know, never
 * coordinates. So the blazon can always be written from it (`blazon.ts`), every classic rule can be
 * asked of it (`advice.ts`), and the picture is worked out for whatever shield it is on (`draw.ts`).
 *
 * It is kept on the page (`Entity.arms`) and goes to players and readers with the page, so nothing
 * GM-only is ever in it. It can come from someone else's backup, so `readArms` builds it again from
 * fixed words and whole numbers and keeps nothing else.
 */

export type Class = 'metal' | 'colour' | 'neutral'

const NAMES = ['or', 'argent', 'gules', 'azure', 'vert', 'sable', 'purpure', 'ermine', 'erminois', 'counter-ermine', 'pean', 'vair', 'tenne', 'sanguine', 'murrey', 'brown', 'celeste', 'rose', 'grey'] as const
export type Tincture = (typeof NAMES)[number]

export interface TinctureInfo {
  /** The herald's word, as the blazon writes it. */
  word: string
  /** The plain word the maker shows. */
  plain: string
  cls: Class
  /** The flat colour. */
  hex: string
  /** A fur: what it is strewn on and with (both plain tinctures). */
  fur?: { on: Tincture; with: Tincture }
  /** Only offered with “Anything goes”. */
  extra?: boolean
}

export const TINCTURES: Record<Tincture, TinctureInfo> = {
  or: { word: 'Or', plain: 'Gold', cls: 'metal', hex: '#e3b23c' },
  argent: { word: 'argent', plain: 'Silver', cls: 'metal', hex: '#f3efe2' },
  gules: { word: 'gules', plain: 'Red', cls: 'colour', hex: '#b5281f' },
  azure: { word: 'azure', plain: 'Blue', cls: 'colour', hex: '#24509e' },
  vert: { word: 'vert', plain: 'Green', cls: 'colour', hex: '#2f7a3b' },
  sable: { word: 'sable', plain: 'Black', cls: 'colour', hex: '#211c19' },
  purpure: { word: 'purpure', plain: 'Purple', cls: 'colour', hex: '#6d3391' },
  ermine: { word: 'ermine', plain: 'Ermine', cls: 'metal', hex: '#f3efe2', fur: { on: 'argent', with: 'sable' } },
  erminois: { word: 'erminois', plain: 'Gold ermine', cls: 'metal', hex: '#e3b23c', fur: { on: 'or', with: 'sable' } },
  'counter-ermine': { word: 'counter-ermine', plain: 'Black ermine', cls: 'colour', hex: '#211c19', fur: { on: 'sable', with: 'argent' } },
  pean: { word: 'pean', plain: 'Black and gold ermine', cls: 'colour', hex: '#211c19', fur: { on: 'sable', with: 'or' } },
  vair: { word: 'vair', plain: 'Vair (blue and white bells)', cls: 'neutral', hex: '#8ea3c9', fur: { on: 'argent', with: 'azure' } },
  tenne: { word: 'tenné', plain: 'Orange', cls: 'colour', hex: '#c9682a', extra: true },
  sanguine: { word: 'sanguine', plain: 'Blood red', cls: 'colour', hex: '#7c1d1d', extra: true },
  murrey: { word: 'murrey', plain: 'Mulberry', cls: 'colour', hex: '#8a2f5b', extra: true },
  brown: { word: 'brown', plain: 'Brown', cls: 'colour', hex: '#6f4a2b', extra: true },
  celeste: { word: 'bleu celeste', plain: 'Sky blue', cls: 'colour', hex: '#77b5dc', extra: true },
  rose: { word: 'rose', plain: 'Pink', cls: 'colour', hex: '#d98aa3', extra: true },
  grey: { word: 'cendrée', plain: 'Grey', cls: 'colour', hex: '#8b8b86', extra: true },
}

export const tinctureOf = (t: Tincture): TinctureInfo => TINCTURES[t]
export const isTincture = (v: unknown): v is Tincture => typeof v === 'string' && Object.hasOwn(TINCTURES, v)
export const ALL_TINCTURES: readonly Tincture[] = NAMES
/** The tinctures of the classic rules: two metals, five colours and the furs. */
export const CLASSIC = ALL_TINCTURES.filter((t) => !tinctureOf(t).extra)
export const PLAIN_TINCTURES = CLASSIC.filter((t) => !tinctureOf(t).fur)

/** What a tincture is at bottom: a fur counts as what it is strewn on (vair as itself). */
export const baseOf = (t: Tincture): Tincture => (t === 'vair' ? t : (tinctureOf(t).fur?.on ?? t))

export const SHIELDS = ['heater', 'spanish', 'kite', 'targe', 'lozenge', 'banner', 'notched'] as const
export type ShieldId = (typeof SHIELDS)[number]
export const SHIELD_NAMES: Record<ShieldId, string> = {
  heater: 'Heater',
  spanish: 'Round-bottomed',
  kite: 'Kite',
  targe: 'Round',
  lozenge: 'Lozenge',
  banner: 'Banner',
  notched: 'Notched',
}

export const LINES = ['plain', 'wavy', 'embattled', 'indented', 'engrailed'] as const
export type Line = (typeof LINES)[number]
export const LINE_NAMES: Record<Line, string> = { plain: 'Straight', wavy: 'Wavy', embattled: 'Battlements', indented: 'Saw-toothed', engrailed: 'Scalloped' }

export const DIVISIONS = ['pale', 'fess', 'bend', 'bend-sinister', 'chevron', 'saltire', 'quarterly'] as const
export type Division = (typeof DIVISIONS)[number]
export const DIVISION_NAMES: Record<Division, { word: string; plain: string }> = {
  pale: { word: 'Per pale', plain: 'Down the middle' },
  fess: { word: 'Per fess', plain: 'Across the middle' },
  bend: { word: 'Per bend', plain: 'Corner to corner' },
  'bend-sinister': { word: 'Per bend sinister', plain: 'Corner to corner, the other way' },
  chevron: { word: 'Per chevron', plain: 'By a rafter' },
  saltire: { word: 'Per saltire', plain: 'Into four by an X' },
  quarterly: { word: 'Quarterly', plain: 'Into quarters' },
}
/** The divisions that can take a line that isn't straight. */
export const LINED_DIVISIONS: readonly Division[] = ['pale', 'fess', 'bend', 'bend-sinister', 'chevron']

export const PATTERNS = ['paly', 'barry', 'bendy', 'bendy-sinister', 'chequy', 'lozengy', 'gyronny'] as const
export type Pattern = (typeof PATTERNS)[number]
export const PATTERN_NAMES: Record<Pattern, { word: string; plain: string }> = {
  paly: { word: 'Paly', plain: 'Upright stripes' },
  barry: { word: 'Barry', plain: 'Stripes across' },
  bendy: { word: 'Bendy', plain: 'Slanting stripes' },
  'bendy-sinister': { word: 'Bendy sinister', plain: 'Slanting stripes, the other way' },
  chequy: { word: 'Chequy', plain: 'Chequers' },
  lozengy: { word: 'Lozengy', plain: 'Diamonds' },
  gyronny: { word: 'Gyronny', plain: 'Eight wedges' },
}

export interface Field {
  kind: 'plain' | 'per' | 'varied'
  /** The first tincture: the whole of a plain field, the chief or dexter part of a split one. */
  t: Tincture
  /** The second tincture of a split or patterned field. */
  t2?: Tincture
  division?: Division
  pattern?: Pattern
  line?: Line
  /** Strewn all over with small charges. */
  semy?: { what: string; t: Tincture }
}

/** A tincture, or the field's two swapped across its line. */
export type Paint = Tincture | 'counterchanged'

/** Small charges on an ordinary. */
export interface Small {
  what: string
  n: number
  t: Tincture
  posture?: string
  sinister?: boolean
}

export const ARRANGEMENTS = ['pale', 'fess', 'bend', 'two-one', 'one-two', 'two-two', 'saltire', 'cross', 'three-two-one', 'crossed'] as const
export type Arrangement = (typeof ARRANGEMENTS)[number]

/** The main thing on the shield: an ordinary (one, or two or three narrow ones) or up to six charges. */
export interface Main {
  what: string
  n: number
  t: Paint
  posture?: string
  /** Facing the other way. */
  sinister?: boolean
  /** An ordinary's edges. */
  line?: Line
  arrangement?: Arrangement
  /** Charges on an ordinary. */
  on?: Small
}

/** Charges round the main thing: either side of an ordinary, round one charge, or in a row above. */
export interface Around {
  what: string
  n: number
  t: Paint
  posture?: string
  sinister?: boolean
  /** With charges as the main thing: in a row along the top, not round it. */
  chief?: boolean
}

export const EDGES = ['base', 'bordure', 'chief', 'canton'] as const
export type EdgeKind = (typeof EDGES)[number]
export interface Edge {
  what: EdgeKind
  t: Tincture
  line?: Line
  on?: Small
}

export interface Arms {
  v: 1
  shield: ShieldId
  field: Field
  main?: Main
  around?: Around
  /** At most one of each, kept in the order of `EDGES`. */
  edge?: Edge[]
}

export const ORDINARIES = ['pale', 'fess', 'bend', 'bend-sinister', 'chevron', 'cross', 'saltire', 'pile', 'pall'] as const
export type OrdinaryId = (typeof ORDINARIES)[number]
export const isOrdinary = (what: string): what is OrdinaryId => (ORDINARIES as readonly string[]).includes(what)

export interface OrdinaryInfo {
  word: string
  /** Two or three of them, narrower, have a name of their own. */
  small?: string
  plain: string
  /** Its edges can take a line that isn't straight. */
  lined?: boolean
  /** How many small charges it can carry. */
  on: number[]
  /** How many charges can stand round it. */
  around: number[]
}
export const ORDINARY: Record<OrdinaryId, OrdinaryInfo> = {
  pale: { word: 'pale', small: 'pallets', plain: 'Upright band', lined: true, on: [1, 2, 3], around: [2, 4, 6] },
  fess: { word: 'fess', small: 'bars', plain: 'Band across', lined: true, on: [1, 2, 3, 5], around: [1, 2, 3, 4, 6] },
  bend: { word: 'bend', small: 'bendlets', plain: 'Slanting band', lined: true, on: [1, 2, 3], around: [2, 6] },
  'bend-sinister': { word: 'bend sinister', small: 'bendlets sinister', plain: 'Slanting band, the other way', lined: true, on: [1, 2, 3], around: [2, 6] },
  chevron: { word: 'chevron', small: 'chevronels', plain: 'Rafter', lined: true, on: [1, 3, 5], around: [1, 3] },
  cross: { word: 'cross', plain: 'Cross', on: [1, 5], around: [4] },
  saltire: { word: 'saltire', plain: 'X-shaped cross', on: [1, 5], around: [4] },
  pile: { word: 'pile', plain: 'Wedge from the top', on: [1, 3], around: [2] },
  pall: { word: 'pall', plain: 'Y-shaped band', on: [1], around: [3] },
}

export const EDGE: Record<EdgeKind, { word: string; plain: string; lined?: boolean; on: number[] }> = {
  base: { word: 'base', plain: 'Band along the foot', lined: true, on: [1] },
  bordure: { word: 'bordure', plain: 'Border', on: [8] },
  chief: { word: 'chief', plain: 'Band along the top', lined: true, on: [1, 2, 3] },
  canton: { word: 'canton', plain: 'Square in the corner', on: [1] },
}

/** A charge's id: an id this version doesn't know is kept (a later version may), and drawn as a disc. */
const ID = /^[a-z][a-z0-9-]{0,30}$/
const idOf = (v: unknown) => (typeof v === 'string' && ID.test(v) ? v : undefined)
const lineOf = (v: unknown): Line | undefined => ((LINES as readonly unknown[]).includes(v) && v !== 'plain' ? (v as Line) : undefined)
const countOf = (v: unknown, most: number) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 ? Math.min(v, most) : 1)
const rec = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined)

function readSmall(v: unknown): Small | undefined {
  const o = rec(v)
  const what = idOf(o?.what)
  if (!o || !what || isOrdinary(what) || !isTincture(o.t)) return undefined
  const posture = idOf(o.posture)
  return { what, n: countOf(o.n, 8), t: o.t, ...(posture ? { posture } : {}), ...(o.sinister === true ? { sinister: true } : {}) }
}

function readField(v: unknown): Field {
  const o = rec(v) ?? {}
  const t = isTincture(o.t) ? o.t : 'argent'
  const t2 = isTincture(o.t2) ? o.t2 : undefined
  const line = lineOf(o.line)
  if (o.kind === 'per' && t2 && (DIVISIONS as readonly unknown[]).includes(o.division)) {
    const division = o.division as Division
    return { kind: 'per', t, t2, division, ...(line && LINED_DIVISIONS.includes(division) ? { line } : {}) }
  }
  if (o.kind === 'varied' && t2 && (PATTERNS as readonly unknown[]).includes(o.pattern)) return { kind: 'varied', t, t2, pattern: o.pattern as Pattern }
  const semy = rec(o.semy)
  const what = idOf(semy?.what)
  return { kind: 'plain', t, ...(semy && what && !isOrdinary(what) && isTincture(semy.t) ? { semy: { what, t: semy.t } } : {}) }
}

/** A field of two parts, so a thing on it can swap the two across the line. */
export const canCounterchange = (f: Field) => f.kind === 'per'

/**
 * The arms built again from fixed words, or nothing when there is no shield to speak of. Anything
 * that makes no sense together (charges on two bars, a line on a cross) is dropped, never mended by
 * guessing, so what is drawn and what the blazon says always agree.
 */
export function readArms(v: unknown): Arms | undefined {
  const o = rec(v)
  if (!o || o.v !== 1) return undefined
  const field = readField(o.field)
  const shield = (SHIELDS as readonly unknown[]).includes(o.shield) ? (o.shield as ShieldId) : 'heater'
  const paint = (p: unknown): Paint | undefined => (p === 'counterchanged' ? (canCounterchange(field) ? 'counterchanged' : field.t === 'argent' ? 'sable' : 'argent') : isTincture(p) ? p : undefined)
  const arms: Arms = { v: 1, shield, field }

  const m = rec(o.main)
  const what = idOf(m?.what)
  const t = paint(m?.t)
  if (m && what && t) {
    if (isOrdinary(what)) {
      const info = ORDINARY[what]
      const n = info.small ? countOf(m.n, 3) : 1
      const line = info.lined ? lineOf(m.line) : undefined
      const on = n === 1 ? readSmall(m.on) : undefined
      arms.main = { what, n, t, ...(line ? { line } : {}), ...(on ? { on: { ...on, n: nearest(on.n, info.on) } } : {}) }
    } else {
      const n = countOf(m.n, 6)
      const posture = idOf(m.posture)
      const arrangement = (ARRANGEMENTS as readonly unknown[]).includes(m.arrangement) ? (m.arrangement as Arrangement) : undefined
      arms.main = { what, n, t, ...(posture ? { posture } : {}), ...(m.sinister === true ? { sinister: true } : {}), ...(arrangement && arrangementsFor(n, true).includes(arrangement) ? { arrangement } : {}) }
    }
  }

  const a = rec(o.around)
  const aWhat = idOf(a?.what)
  const aT = paint(a?.t)
  if (arms.main && a && aWhat && !isOrdinary(aWhat) && aT) {
    const posture = idOf(a.posture)
    const counts = aroundCounts(arms.main, a.chief === true)
    if (counts.length) {
      const chief = !isOrdinary(arms.main.what) && (a.chief === true || arms.main.n > 1)
      arms.around = { what: aWhat, n: nearest(countOf(a.n, 6), counts), t: aT, ...(posture ? { posture } : {}), ...(a.sinister === true ? { sinister: true } : {}), ...(chief ? { chief: true } : {}) }
    }
  }

  const edges: Edge[] = []
  for (const kind of EDGES) {
    const e = (Array.isArray(o.edge) ? o.edge : []).map(rec).find((x) => x?.what === kind)
    if (!e || !isTincture(e.t)) continue
    const line = EDGE[kind].lined ? lineOf(e.line) : undefined
    const on = readSmall(e.on)
    edges.push({ what: kind, t: e.t, ...(line ? { line } : {}), ...(on ? { on: { ...on, n: nearest(on.n, EDGE[kind].on) } } : {}) })
  }
  if (edges.length) arms.edge = edges
  return arms
}

/** The nearest of the counts allowed. */
export function nearest(n: number, allowed: number[]): number {
  return allowed.reduce((best, x) => (Math.abs(x - n) < Math.abs(best - n) ? x : best), allowed[0])
}

/** How many charges can stand round the main thing (in a row above it, when `chief`). */
export function aroundCounts(main: Main, chief: boolean): number[] {
  if (isOrdinary(main.what)) return main.n === 1 ? ORDINARY[main.what].around : []
  return chief || main.n > 1 ? [1, 2, 3] : [3, 4]
}

/** The ways a number of charges can be set out; the first is the usual one. */
export function arrangementsFor(n: number, long = false): Arrangement[] {
  switch (n) {
    case 2:
      return long ? ['fess', 'pale', 'crossed'] : ['fess', 'pale']
    case 3:
      return ['two-one', 'pale', 'fess', 'bend', 'one-two']
    case 4:
      return ['two-two', 'cross']
    case 5:
      return ['saltire', 'cross']
    case 6:
      return ['three-two-one']
    default:
      return []
  }
}

export const ARRANGEMENT_NAMES: Record<Arrangement, { word: string; plain: string }> = {
  pale: { word: 'in pale', plain: 'One above another' },
  fess: { word: 'in fess', plain: 'Side by side' },
  bend: { word: 'in bend', plain: 'Slanting' },
  'two-one': { word: 'two and one', plain: 'Two above one' },
  'one-two': { word: 'one and two', plain: 'One above two' },
  'two-two': { word: 'two and two', plain: 'Two above two' },
  saltire: { word: 'in saltire', plain: 'Like the five on a die' },
  cross: { word: 'in cross', plain: 'In a cross' },
  'three-two-one': { word: 'three, two and one', plain: 'Three, two and one' },
  crossed: { word: 'in saltire', plain: 'Crossed' },
}

/** A plain shield to begin from. */
export const blankArms = (): Arms => ({ v: 1, shield: 'heater', field: { kind: 'plain', t: 'argent' } })

/** Whether two arms are the same design. */
export const sameArms = (a: Arms | undefined, b: Arms | undefined) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
