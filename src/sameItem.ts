import type { Entity } from './db'

/**
 * What isn't part of what an item is: where it is, how many there are, who sees it and when it was made
 * or touched. The server's piles leave out the same (`item_itself` in
 * supabase/migrations/20261230150001_shop_piles.sql): change one and change the other (tests/quick-presses.spec.ts
 * reads both).
 */
export const NOT_THE_ITEM = ['id', 'quantity', 'heldBy', 'visibility', 'revealedTo', 'revealAt', 'createdAt', 'updatedAt'] as const satisfies readonly (keyof Entity)[]

/** A page as text, whatever the order of its keys; a field with nothing in it (undefined or null) counts as not there, as on the server. */
const asText = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(asText).join()}]`
    : v && typeof v === 'object'
      ? `{${Object.entries(v)
          .filter(([, x]) => x !== undefined && x !== null)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([k, x]) => `${JSON.stringify(k)}:${asText(x)}`)
          .join()}}`
      : (JSON.stringify(v) ?? 'null')

/** Everything written on an item: its words, details, price, tags, picture, campaign and secrets, and any field added to a page later. */
export const itemItself = (e: Entity) => {
  const rest: Partial<Entity> = { ...e }
  for (const k of NOT_THE_ITEM) delete rest[k]
  return asText(rest)
}

/** The very same people read both, now and on a day it is due to be revealed. */
const sameReaders = (a: Entity, b: Entity) => a.visibility === b.visibility && a.revealAt === b.revealAt && asText([...(a.revealedTo ?? [])].sort()) === asText([...(b.revealedTo ?? [])].sort())

/** Two pages for the same thing, read by the same people: only these are ever put together (Party loot). A field that differs keeps them apart, so nothing on either is lost. */
export const sameItem = (a: Entity, b: Entity) => a.id !== b.id && a.type === 'item' && b.type === 'item' && !a.template && sameReaders(a, b) && itemItself(a) === itemItself(b)
