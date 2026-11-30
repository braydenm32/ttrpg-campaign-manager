import type { Entity } from './db'
import { roll, rollDie } from './dice'
import { stripSecrets } from './Markdown'

/**
 * Random tables the GM writes: one entry per line, rolled on with one click.
 *  - "3x Goblins" makes an entry three times as likely (so does writing it three times).
 *  - "{2d6}" inside an entry rolls dice: "{2d6} goblins" gives "7 goblins".
 *  - "{Weather}" rolls on the table called Weather, so tables can build on each other.
 *  - Blank lines and lines starting with # are ignored (notes for the GM: players never get them).
 */

interface Entry {
  text: string
  weight: number
}

export function tableEntries(t: Entity): Entry[] {
  return (t.entries ?? [])
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const m = line.match(/^(\d+)\s*[x×]\s+(.+)$/i)
      return m ? { text: m[2], weight: Math.max(1, Math.min(1000, Number(m[1]))) } : { text: line, weight: 1 }
    })
}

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

/** Rolls on a table. Other tables are looked up by name for "{Table name}". */
export function rollOnTable(t: Entity, tables: Entity[], depth = 0): string {
  const entries = tableEntries(t)
  if (!entries.length) return '*(this table has no entries yet)*'
  const total = entries.reduce((s, e) => s + e.weight, 0)
  let pick = rollDie(total) - 1
  const entry = entries.find((e) => (pick -= e.weight) < 0) ?? entries[0]
  return entry.text.replace(/\{([^{}]+)\}/g, (whole, inner: string) => {
    const name = inner.trim().toLowerCase()
    const sub = tables.find((x) => x.name.trim().toLowerCase() === name)
    if (sub) return depth < 6 ? rollOnTable(sub, tables, depth + 1) : whole
    try {
      return String(roll(inner).total)
    } catch {
      return whole
    }
  })
}
