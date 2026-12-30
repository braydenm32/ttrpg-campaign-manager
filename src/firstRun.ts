import type { World } from './db'
import { exampleOf } from './example/load'

/**
 * Small sums for the first minutes (round 3, the owner's answer 19a): which of Getting started's
 * steps leads, the steps that came later, and the game list in the New campaign box.
 */

/** The steps a game world's Getting started had before the party and the first session were added. */
export const OLD_GAME_STEPS = ['import', 'campaign', 'pages', 'map', 'reveal', 'invite', 'example', 'toolbox']

/** The steps added in round 3 (FIRSTRUN-6): a world that had finished the others counts them as done. */
export const NEW_STEPS = ['party', 'session']

/**
 * The one step Getting started leads with (FIRSTRUN-16): the first not yet done that isn't optional,
 * else the first optional one left, else none.
 */
export function leadStep<S extends { optional?: boolean }>(steps: S[], ticked: (s: S) => boolean): S | undefined {
  const left = steps.filter((s) => !ticked(s))
  return left.find((s) => !s.optional) ?? left[0]
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']

/** A small count in words ("nine"), a bigger one in figures. */
export const countWord = (n: number) => WORDS[n] ?? String(n)

/**
 * The games in the New campaign box, the most played first (FIRSTRUN-10), then the rest as the
 * app lists them, with "System agnostic" and "Other" last. Nothing is taken away or renamed.
 */
const FIRST = ['D&D 5e (2024)', 'D&D 5e (2014)', 'Pathfinder 2e', 'Daggerheart', 'Call of Cthulhu 7e', 'Starfinder 2e']
const LAST = ['System agnostic', 'Other']
export function gamesInOrder(all: readonly string[]) {
  const first = FIRST.filter((g) => all.includes(g))
  const last = LAST.filter((g) => all.includes(g))
  return [...first, ...all.filter((g) => !first.includes(g) && !last.includes(g)), ...last]
}

/** The games said in a world's or a campaign's own words ("Any system (5e notes for the GM)"), which the list doesn't have: a box that offers games needs a line for each, or it shows the first game while keeping another (WORLDBUILDING-2). */
export const notListed = (all: readonly string[], ...own: string[]) => [...new Set(own)].filter((s) => s && !all.includes(s))

/** The name the New campaign box suggests: "The first campaign", or the next number in a world that has some. */
export const suggestedCampaignName = (count: number) => (count ? `Campaign ${count + 1}` : 'The first campaign')

/** An example world's own guide page (its Start Here tour and the others, tagged `guide`): read as a guide (FIRSTRUN-8). */
export const isExampleGuide = (e: { type: string; tags: string[]; template?: boolean }, world: World | null | undefined) =>
  !!world && !!exampleOf(world) && e.type === 'custom' && !e.template && e.tags.includes('guide')
