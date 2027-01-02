import { gameOf } from './sheetSetup'

/**
 * Words at the table that follow the game (JOURNEYS-34). Call of Cthulhu has no inspiration, and no goblins:
 * its keeper hands out Luck and skill ticks, and fights cultists. Blades in the Dark has none either: foes there
 * have no numbers at all, and a night ends in coin and xp. Every other game reads as before.
 */

/** This game's words for something, or everyone else's. */
const by = <T>(system: string | undefined, words: Record<string, T>, others: T) => words[gameOf(system)] ?? others

/** Whether the game has inspiration (or hero points) to hand out. One already given is shown and can be taken back in any game. */
export const hasInspiration = (system?: string) => by(system, { coc: false, blades: false }, true)

/** The add box's example: “4 goblins hp 7 ac 15”. */
export const foesExample = (system?: string) => by(system, { coc: '4 cultists hp 11', blades: '4 thugs' }, '4 goblins hp 7 ac 15')

/** The same on Prepare, where a fight is planned. */
export const plannedFoesExample = (system?: string) => by(system, { coc: '4 cultists hp 11', blades: '4 guards' }, '4 bandits hp 11 ac 12')

/** A saved roll's example: its name and its dice. */
export const rollExample = (system?: string) => by(system, { coc: { name: 'Spot Hidden', dice: 'd100' }, blades: { name: 'Prowl', dice: 'risky 2' } }, { name: 'Goblin attack', dice: 'd20+4' })

/** What an award at the end of the night might be. */
export const awardExample = (system?: string) => by(system, { coc: 'An award: 5 Luck, or a skill to tick…', blades: 'An award: 2 coin, or 1 xp in Prowess…' }, 'An award: Bravest Fool…')
