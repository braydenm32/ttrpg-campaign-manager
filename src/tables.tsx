import type { Entity } from './db'
import { roll, rollDie } from './dice'
import { stripSecrets } from './Markdown'

/**
 * Random tables the GM writes: one entry per line, rolled on with one click.
 *  - "3x Goblins" makes an entry three times as likely (so does writing it three times).
 *  - With a die to roll ("Roll with: 2d6"), "2-4: Goblins" gives a line its own numbers.
 *  - "{2d6}" inside an entry rolls dice: "{2d6} goblins" gives "7 goblins".
 *  - "{Weather}" rolls on the table called Weather, so tables can build on each other.
 *  - Blank lines and lines starting with # are ignored (notes for the GM: players never get them).
 */

/**
 * For players: a "{Name}" that is neither dice nor a table they can see points at a GM-only table, so
 * it reads "something" instead of that table's name. (The server does the same for the lines a
 * player's app is sent, in player_view.)
 */
export function hideHiddenTables(text: string, tables: Entity[]) {
  const seen = new Set(tables.filter((t) => t.type === 'table').map((t) => t.name.trim().toLowerCase()))
  return text.replace(/\{([^{}]+)\}/g, (whole, inner: string) => {
    if (seen.has(inner.trim().toLowerCase())) return whole
    try {
      roll(inner)
      return whole
    } catch {
      return 'something'
    }
  })
}

/**
 * A table's lines as listed on its page: no # notes, and for players no secret passages (a line can
 * be one) and, given the tables they can see, no names of GM-only ones.
 */
export function listedEntries(t: Entity, showSecrets: boolean, tables?: Entity[]) {
  return (t.entries ?? [])
    .filter((line) => line.trim() && !line.trim().startsWith('#'))
    .map((line) => (showSecrets ? line : stripSecrets(line).trim()))
    .map((line) => (showSecrets || !tables ? line : hideHiddenTables(line, tables)))
    .filter(Boolean)
}

/**
 * A line's own numbers on a table with a die ("1-3: Rats", "4. A door"), and the rest of it. Only
 * read when the table says what to roll with, so a line like "2-3 bandits" stays as written otherwise.
 */
const RANGE = /^(\d{1,4})(?:\s*[-–]\s*(\d{1,4}))?\s*[:.)]\s+(.+)$/

/** One line of a table, with the numbers it answers to. */
interface Slot {
  /** The line as written (for "Use each line once"). */
  raw: string
  text: string
  lo: number
  hi: number
  /** Which time this line appears (a line written twice is two lines). */
  nth: number
}

/** The table's lines with their numbers: "1-3:" where written (with a die), else one number per line, "3x" taking three. */
export function tableSlots(t: Pick<Entity, 'entries' | 'tableDie'>): Slot[] {
  const ranged = !!t.tableDie?.trim()
  const seen = new Map<string, number>()
  const out: Slot[] = []
  let next = 1
  for (const line of t.entries ?? []) {
    const raw = line.trim()
    if (!raw || raw.startsWith('#')) continue
    const nth = (seen.get(raw) ?? 0) + 1
    seen.set(raw, nth)
    const r = ranged ? raw.match(RANGE) : null
    if (r) {
      const lo = Number(r[1])
      const hi = Math.max(lo, Number(r[2] ?? r[1]))
      out.push({ raw, text: r[3], lo, hi, nth })
      next = hi + 1
      continue
    }
    const m = raw.match(/^(\d+)\s*[x×]\s+(.+)$/i)
    const weight = m ? Math.max(1, Math.min(1000, Number(m[1]))) : 1
    out.push({ raw, text: m ? m[2] : raw, lo: next, hi: next + weight - 1, nth })
    next += weight
  }
  return out
}

/** What a roll on a table came to: the number, the line, and its parts, so one part can be rolled again. */
export interface Rolled {
  tableId: string
  table: string
  /** The number rolled (on the table's die, or one per line). */
  n: number
  /** What was rolled: the table's die ("2d6"), else "d" and the number of lines. */
  die: string
  /** The line picked (its text as written), or none when nothing answers to that number. */
  line?: string
  parts: RollPart[]
}
export type RollPart = { text: string } | { dice: string; total: number } | { sub: Rolled } | { missing: string }

/** Lines used up on tables that use each line once, by table id (the GM's, kept in gmScreen.usedLines). */
export type UsedLines = Record<string, string[]>

const usedCount = (used: UsedLines | undefined, t: Entity, raw: string) => (used?.[t.id] ?? []).filter((x) => x === raw).length

/** The roll as text: sub-tables and dice filled in. */
export function rolledText(r: Rolled): string {
  return r.parts.map((p) => ('text' in p ? p.text : 'dice' in p ? String(p.total) : 'sub' in p ? rolledText(p.sub) : p.missing)).join('')
}

/**
 * Rolls on a table: a number on its die, the line that answers to it, then dice and other tables in
 * that line ("{2d6}", "{Weather}"). With `used`, a table set to use each line once skips the lines
 * already used, and what this roll used is added to it (the caller saves it).
 */
export function rollTable(t: Entity, tables: Entity[], opts: { used?: UsedLines; depth?: number } = {}): Rolled {
  const depth = opts.depth ?? 0
  const slots = tableSlots(t)
  const last = slots.reduce((m, x) => Math.max(m, x.hi), 0)
  const die = t.tableDie?.trim() || `d${Math.max(1, last)}`
  const base = { tableId: t.id, table: t.name, die }
  if (!slots.length) return { ...base, n: 0, parts: [{ text: '*(this table has no entries yet)*' }] }
  const once = !!t.tableOnce && !!opts.used
  const left = once ? slots.filter((x) => usedCount(opts.used, t, x.raw) < x.nth) : slots
  if (!left.length) return { ...base, n: 0, parts: [{ text: '*(every line has been used: start the table over to use them again)*' }] }
  const throwDie = () => {
    try {
      return roll(die).total
    } catch {
      return rollDie(Math.max(1, last))
    }
  }
  let n = throwDie()
  // Skipping used lines: roll again (so a 2d6 table keeps its odds), then pick from what's left.
  for (let i = 0; i < 60 && once && !left.some((x) => n >= x.lo && n <= x.hi); i++) n = throwDie()
  let slot = left.find((x) => n >= x.lo && n <= x.hi)
  if (!slot && once) {
    slot = left[rollDie(left.length) - 1]
    n = slot.lo + rollDie(slot.hi - slot.lo + 1) - 1
  }
  if (!slot) return { ...base, n, parts: [{ text: `*(nothing on ${n})*` }] }
  if (once) (opts.used![t.id] ??= []).push(slot.raw)
  return { ...base, n, line: slot.raw, parts: lineParts(slot.text, tables, { ...opts, depth }) }
}

/** A line's text with its "{…}" rolled: dice, other tables (up to six deep), or left as written. */
function lineParts(text: string, tables: Entity[], opts: { used?: UsedLines; depth: number }): RollPart[] {
  const parts: RollPart[] = []
  let at = 0
  for (const m of text.matchAll(/\{([^{}]+)\}/g)) {
    if (m.index! > at) parts.push({ text: text.slice(at, m.index) })
    parts.push(partFor(m[1], m[0], tables, opts))
    at = m.index! + m[0].length
  }
  if (at < text.length) parts.push({ text: text.slice(at) })
  return parts
}

function partFor(inner: string, whole: string, tables: Entity[], opts: { used?: UsedLines; depth: number }): RollPart {
  const name = inner.trim().toLowerCase()
  const sub = tables.find((x) => x.name.trim().toLowerCase() === name)
  if (sub) return opts.depth < 6 ? { sub: rollTable(sub, tables, { ...opts, depth: opts.depth + 1 }) } : { missing: whole }
  try {
    return { dice: inner.trim(), total: roll(inner).total }
  } catch {
    return { missing: whole }
  }
}

/** The parts of a roll that can be rolled again on their own: dice, and other tables (each with its path). */
export function rerollable(r: Rolled, path: number[] = []): { path: number[]; label: string; now: string }[] {
  return r.parts.flatMap((p, i) =>
    'dice' in p
      ? [{ path: [...path, i], label: p.dice, now: String(p.total) }]
      : 'sub' in p
        ? [{ path: [...path, i], label: p.sub.table, now: rolledText(p.sub) }, ...rerollable(p.sub, [...path, i])]
        : [],
  )
}

/** The roll with one part rolled again (a path from rerollable); everything else stays as it was. */
export function rerollPart(r: Rolled, path: number[], tables: Entity[], opts: { used?: UsedLines } = {}): Rolled {
  const [i, ...rest] = path
  const p = r.parts[i]
  if (!p) return r
  let next: RollPart = p
  if ('dice' in p && !rest.length) {
    try {
      next = { dice: p.dice, total: roll(p.dice).total }
    } catch {
      next = p
    }
  } else if ('sub' in p) {
    if (rest.length) next = { sub: rerollPart(p.sub, rest, tables, opts) }
    else {
      const t = tables.find((x) => x.id === p.sub.tableId)
      if (t) next = { sub: rollTable(t, tables, { ...opts, depth: 1 }) }
    }
  }
  return { ...r, parts: r.parts.map((x, j) => (j === i ? next : x)) }
}

/**
 * A table's lines as its page lists them, each with the numbers it answers to ("4", "5-7"): for
 * players their own lines (listedEntries), numbered as their rolls number them. `used`: the GM's
 * lines already used on a table that uses each line once, marked.
 */
export function numberedLines(t: Entity, showSecrets: boolean, tables?: Entity[], used?: string[]) {
  const visible = showSecrets ? t : { ...t, entries: listedEntries(t, false, tables) }
  const left = [...(used ?? [])]
  return tableSlots(visible).map((x) => {
    const k = left.indexOf(x.raw)
    if (k >= 0) left.splice(k, 1)
    return { label: x.lo === x.hi ? String(x.lo) : `${x.lo}–${x.hi}`, text: x.text, used: k >= 0 }
  })
}

/** Rolls on a table, as text. Other tables are looked up by name for "{Table name}". */
export function rollOnTable(t: Entity, tables: Entity[]): string {
  return rolledText(rollTable(t, tables))
}
