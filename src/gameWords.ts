import { gameOf } from './sheetSetup'

/**
 * Words at the table that follow the game (JOURNEYS-34). Call of Cthulhu has no inspiration, and no goblins:
 * its keeper hands out Luck and skill ticks, and fights cultists. Every other game reads as before.
 */

/** Whether the game has inspiration (or hero points) to hand out. One already given is shown and can be taken back in any game. */
export const hasInspiration = (system?: string) => gameOf(system) !== 'coc'

/** The add box's example: “4 goblins hp 7 ac 15”. */
export const foesExample = (system?: string) => (gameOf(system) === 'coc' ? '4 cultists hp 11' : '4 goblins hp 7 ac 15')

/** The same on Prepare, where a fight is planned. */
export const plannedFoesExample = (system?: string) => (gameOf(system) === 'coc' ? '4 cultists hp 11' : '4 bandits hp 11 ac 12')

/** A saved roll's example: its name and its dice. */
export const rollExample = (system?: string) => (gameOf(system) === 'coc' ? { name: 'Spot Hidden', dice: 'd100' } : { name: 'Goblin attack', dice: 'd20+4' })

/** What an award at the end of the night might be. */
export const awardExample = (system?: string) => (gameOf(system) === 'coc' ? 'An award: 5 Luck, or a skill to tick…' : 'An award: Bravest Fool…')
