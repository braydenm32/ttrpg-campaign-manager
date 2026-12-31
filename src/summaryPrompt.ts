import type { CustomType, Entity } from './db'

/**
 * The lines the ready-made templates carry where a summary goes: a prompt, not words about anyone
 * (PAGES-43). A page made from one starts with the box empty and the prompt in grey, so the filler never
 * stands in a list or reaches players.
 */
const PROMPTS = ['Who they are, in one line', 'What it is, in one line', 'Who they are in one line', 'A town in one line', 'The job in one line']

/** Whether a summary is only a template's prompt. */
export const isSummaryPrompt = (summary: string) => PROMPTS.includes(summary.trim())

/** What the empty Summary box says in grey. */
export function summaryHint(e: Pick<Entity, 'type' | 'customType'>, kinds: Pick<CustomType, 'id' | 'one'>[] | undefined) {
  const kind = e.type === 'custom' ? kinds?.find((c) => c.id === e.customType)?.one.trim().toLowerCase() : undefined
  const ask = kind === 'family' ? 'Who they are' : kind === 'beast' ? 'What it is' : null
  return ask ? `${ask}, in one line. Shown in lists and on map pins` : 'One line shown in lists and on map pins'
}
