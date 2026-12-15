import type { World } from '../db'

/**
 * How arms are drawn: flat colour, or hatched ink (lines and dots standing for the colours). Kept
 * apart from the drawing itself, so a screen that only offers the choice doesn't bring the drawing along.
 */
export type Look = 'flat' | 'ink'
export const LOOKS: Look[] = ['flat', 'ink']
export const LOOK_NAMES: Record<Look, string> = { flat: 'Flat colour', ink: 'Hatched ink' }
export const lookOf = (v: unknown): Look => (v === 'ink' ? 'ink' : 'flat')

/** The world's way of drawing arms: flat colour unless it says hatched ink. */
export const worldLook = (world: Pick<World, 'armsLook'> | null | undefined): Look => lookOf(world?.armsLook)
