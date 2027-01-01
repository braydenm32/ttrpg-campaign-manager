import type { World } from '../db'

/**
 * “Look at this” reaches players at once (LIVE-6). What the GM is showing right now (a handout, cards
 * laid or turned, a map, several at once, scene art) travels to the cloud with the world, as ever, and a
 * player's app fetches it from `member_world`, as ever; but an app fetches at most every 30 seconds, so a
 * turned card could wait that long. So when a push to the cloud changed what is shown, the GM's app says
 * one word in the GM's own room of the live table (`table:<world>`, where only GMs can send): `shown`,
 * with a made-up id and nothing else: not what is shown, nor that it is for some players only. An app
 * that hears it fetches now instead of at its next turn (src/cloud/share.ts). The ordinary `changed` that
 * follows in the members' room carries the same id, so one push is fetched once.
 */
export const SHOWN = 'shown'

/** What of a world is on players' screens now. */
const ON_SCREEN = ['showing', 'showingFor', 'spread', 'sceneArt'] as const satisfies readonly (keyof World)[]

/** Whether what is on players' screens differs between the world as it last went up and as it goes now. */
export function shownChanged(before: Record<string, unknown> | undefined, after: Record<string, unknown>) {
  return ON_SCREEN.some((k) => JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after[k] ?? null))
}

/** The id a `shown` or `changed` message carries, read defensively: a short word, or nothing. */
export const pushIn = (p: unknown) => {
  const id = (p as { push?: unknown } | undefined)?.push
  return typeof id === 'string' && id.length > 0 && id.length <= 64 ? id : undefined
}

/** The least time between two fetches asked for by `shown`: a GM turning cards quickly is one or two fetches, not ten. */
export const SHOWN_GAP = 1500
