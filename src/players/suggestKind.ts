import type { EntityType } from '../db'

/**
 * "Suggest a new page" asks what it is (PLAYERS-16). The server keeps only a suggestion's name, line
 * and text (`suggest_page`), so the kind travels as the first line of the text, in words a GM on an
 * older version reads as they are: “Kind of page: Person”. The GM's review reads it back, picks that
 * kind for them and leaves the line out of the page it makes.
 */

/** What a player picks from, and the kind of page each makes. */
export const SUGGEST_KINDS: { label: string; type: EntityType }[] = [
  { label: 'Person', type: 'npc' },
  { label: 'Place', type: 'location' },
  { label: 'Group or faction', type: 'faction' },
  { label: 'Thing', type: 'item' },
  { label: 'Something else', type: 'lore' },
]

const LINE = /^Kind of page: (.+)\r?\n?/

/** The text to send: the kind's line first, then what the player wrote ('' kind: the text alone). */
export const withKind = (label: string, body: string) => (SUGGEST_KINDS.some((k) => k.label === label) ? `Kind of page: ${label}\n${body}` : body)

/** The kind a suggestion's text names (one of SUGGEST_KINDS only), and the text without that line. */
export function readKind(body: string): { type?: EntityType; body: string } {
  const m = body.match(LINE)
  const kind = m && SUGGEST_KINDS.find((k) => k.label === m[1].trim())
  return kind ? { type: kind.type, body: body.slice(m[0].length) } : { body }
}
