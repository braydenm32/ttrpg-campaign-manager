import type { World } from '../db'
import { lookOf, type Look } from './draw'

/** The world's way of drawing arms: flat colour unless it says hatched ink. */
export const worldLook = (world: Pick<World, 'armsLook'> | null | undefined): Look => lookOf(world?.armsLook)
