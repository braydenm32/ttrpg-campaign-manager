import { isDetailList, mergeFields } from './mergeFields'
import { mergeLectern, told, type Told } from './mergeLectern'
import { mergeLines } from './mergeLines'
import { mergeFog, mergeGmScreen, mergePart, same } from './mergeParts'

/**
 * Parts of a row that are merged piece by piece rather than whole when both devices changed them:
 * a session's prep (its opening, scenes, clues and encounters) and a corkboard's cards and strings.
 */
const BY_PIECE: Partial<Record<string, string[]>> = { sessions: ['prep'], boards: ['cards', 'strings'] }

/**
 * Merges a row changed both here and on another device since they last agreed (base): each part
 * (field) takes this device's value if it changed here, and the other device's otherwise. Where
 * both changed the same part, a session's prep and a board's cards are merged entry by entry, a
 * page's details detail by detail (src/cloud/mergeFields.ts), a session's Lectern combatant by combatant
 * (src/cloud/mergeLectern.ts), its What happened line by line (src/cloud/mergeLines.ts) and the GM's own things on a world (gmScreen) each kind on its own
 * (mergeGmScreen in src/cloud/mergeParts.ts), a map's fog apart from the picture painted of it (mergeFog);
 * anything else keeps this device's value. Returns the merged row, whether both sides changed the
 * same part in a way that couldn't be merged, and which parts those were; `say` hears what the fight's
 * hit points and the pictures over a map have to tell.
 *
 * `base` must be the last thing both devices had: what this device sent and never heard back about is
 * worked out before this is asked (src/cloud/ownSends.ts).
 */
export function mergeRows(base: Record<string, unknown>, mine: Record<string, unknown>, theirs: Record<string, unknown>, table?: string, say: Told = told()) {
  const merged: Record<string, unknown> = { ...theirs }
  const clashed: string[] = []
  for (const k of new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(theirs)])) {
    if (same(mine[k], base[k])) continue
    let value = mine[k]
    // Both sides always move "updatedAt", so that alone isn't a clash.
    // (Nor is the very same change on both, except where hit points add up: 5 on each is 10.)
    const adds = (table === 'entities' && k === 'fields') || (table === 'sessions' && k === 'lectern')
    if (k !== 'updatedAt' && !same(theirs[k], base[k]) && (adds || !same(theirs[k], mine[k]))) {
      if (table === 'entities' && k === 'fields' && isDetailList(base[k]) && isDetailList(mine[k]) && isDetailList(theirs[k])) {
        // A page's details, one by one (a character's HP from the tracker and the player's phone).
        const m = mergeFields(base[k], mine[k], theirs[k])
        value = m.value
        if (m.clash) clashed.push(k)
      } else if (table && BY_PIECE[table]?.includes(k)) {
        const m = mergePart(base[k], mine[k], theirs[k])
        value = m.value
        if (m.clash) clashed.push(k)
      } else if (table === 'sessions' && k === 'lectern') {
        // The fight and the rest of the Lectern, from both devices (src/cloud/mergeLectern.ts). Never a clash to
        // tell of: what couldn't be put together is play passing by, not worth keeping.
        value = mergeLectern(base[k], mine[k], theirs[k], say)
      } else if (table === 'sessions' && k === 'happened' && [base[k] ?? '', mine[k], theirs[k]].every((v) => typeof v === 'string')) {
        // Notes from play written on both, line by line (src/cloud/mergeLines.ts); the same line reworded twice is still a clash.
        const both = mergeLines((base[k] ?? '') as string, mine[k] as string, theirs[k] as string)
        if (both === undefined) clashed.push(k)
        else value = both
      } else if (table === 'maps' && k === 'fog') {
        const m = mergeFog(base[k], mine[k], theirs[k])
        value = m.value
        if (m.clash) clashed.push(k)
      } else if (table === 'worlds' && k === 'gmScreen') {
        // The GM's own things, each kind on its own (a star on the phone, a margin comment on the laptop).
        const m = mergeGmScreen(base[k], mine[k], theirs[k], say)
        value = m.value
        if (m.clash) clashed.push(k)
      } else if (!same(theirs[k], mine[k])) clashed.push(k)
    }
    if (value === undefined) delete merged[k]
    else merged[k] = value
  }
  return { merged, clash: clashed.length > 0, clashed }
}
