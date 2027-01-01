import { gameOf } from './sheetSetup'

/** Over a tool whose numbers and prices take D&D for granted, in a game that isn't it (WORDS-16). Nothing in D&D. */
export function WrittenForDnd({ what, system }: { what: string; system: string | undefined }) {
  return gameOf(system) === 'dnd' ? null : <p className="muted small written-for-dnd">{what} written for D&amp;D 5e, change to suit.</p>
}
