import type { GmScreen } from '../db'

/**
 * The sums sync uses to merge something changed on two devices since they last agreed, piece by
 * piece where it can (src/cloud/sync.ts mergeRows). Pure, so they are tested without a browser
 * (tests/merge-parts.spec.ts).
 */

/** JSON with sorted keys, so the same data always gives the same fingerprint (the cloud reorders keys). */
export function stableStringify(v: unknown): string {
  if (v === undefined) return 'null'
  if (v === null || typeof v !== 'object') return JSON.stringify(v)
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`
  const o = v as Record<string, unknown>
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(',')}}`
}

export const same = (a: unknown, b: unknown) => stableStringify(a) === stableStringify(b)

type Item = Record<string, unknown> & { id: string }
/** A list whose entries all have their own (different) ids, so it can be merged entry by entry. */
export const idList = (v: unknown): v is Item[] =>
  Array.isArray(v) && v.every((x) => !!x && typeof x === 'object' && typeof (x as Item).id === 'string') && new Set(v.map((x) => (x as Item).id)).size === v.length

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * Merges a list changed on both devices entry by entry (by id): an entry added on either side is
 * kept, one deleted on one side and untouched on the other goes, and an entry changed on both
 * sides keeps this device's version (a clash). One side's deletion never wins over the other's edit.
 * The order follows whichever side reordered it (this device's, when both did).
 */
export function mergeList(base: Item[], mine: Item[], theirs: Item[]) {
  const B = new Map(base.map((x) => [x.id, x]))
  const M = new Map(mine.map((x) => [x.id, x]))
  const T = new Map(theirs.map((x) => [x.id, x]))
  let clash = false
  const pick = (id: string) => {
    const b = B.get(id)
    const m = M.get(id)
    const t = T.get(id)
    if (same(m, b)) return t
    if (same(t, b) || same(m, t)) return m
    // Changed on both sides. A deletion on one side gives way to the other side's edit.
    if (!m || !t) return m ?? t
    clash = true
    return m
  }
  // Start from the side that reordered, then slot the other side's new entries in after the entry they followed there.
  const order = (xs: Item[], keep: Map<string, Item>) => xs.filter((x) => B.has(x.id) && keep.has(x.id)).map((x) => x.id)
  const moved = (xs: Item[], map: Map<string, Item>) => !same(order(xs, map), order(base, map))
  const [lead, other] = moved(mine, M) || !moved(theirs, T) ? [mine, theirs] : [theirs, mine]
  const ids = lead.map((x) => x.id)
  other.forEach((x, i) => {
    if (ids.includes(x.id)) return
    const after = i ? ids.indexOf(other[i - 1].id) : -1
    ids.splice(after + 1, 0, x.id)
  })
  const list = ids.flatMap((id) => {
    const v = pick(id)
    return v ? [v] : []
  })
  return { list, clash }
}

/** Merges one part changed on both devices, where it can be: lists entry by entry, the prep sheet part by part. */
export function mergePart(base: unknown, mine: unknown, theirs: unknown): { value: unknown; clash: boolean } {
  if (same(mine, base)) return { value: theirs, clash: false }
  if (same(theirs, base) || same(mine, theirs)) return { value: mine, clash: false }
  if (idList(base) && idList(mine) && idList(theirs)) {
    const { list, clash } = mergeList(base, mine, theirs)
    return { value: list, clash }
  }
  if (plain(base) && plain(mine) && plain(theirs)) {
    const out: Record<string, unknown> = {}
    let clash = false
    for (const k of new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(theirs)])) {
      const m = mergePart(base[k], mine[k], theirs[k])
      clash ||= m.clash
      if (m.value !== undefined) out[k] = m.value
    }
    return { value: out, clash }
  }
  return { value: mine, clash: true }
}

// ---------- the GM's own things (World.gmScreen) ----------

/**
 * The GM's own things that are plain lists of names or ids with no doubles (bookmarked pages,
 * starred tools, the conditions list, map packs on and off): a name added on either device is kept
 * and one taken off on either goes.
 */
const GM_SETS: readonly (keyof GmScreen)[] = ['pages', 'tools', 'conditions', 'mapPacks', 'packsOff']

/**
 * The GM's own things kept by the id of what they belong to (a page, a map, a session, a chapter, a
 * pin, a day…): each entry is merged on its own, so a secret want written on one device and a
 * margin comment written on another both stay. One entry is still one piece (a list with ids inside
 * it aside): where both devices changed the same entry, this device's is kept and it counts as a clash.
 */
const GM_BY_ID: readonly (keyof GmScreen)[] = [
  'sheets',
  'usedLines',
  'conditionCounts',
  'fromNotes',
  'mapLayers',
  'mapAges',
  'pictureLayers',
  'hexcrawl',
  'tables',
  'packKept',
  'weatherDays',
  'clockFills',
  'revealOn',
  'cardFaces',
  'keepsakes',
  'campaignSummaries',
  'storyNotes',
  'hooks',
  'brought',
  'planners',
  'happened',
  'tokenLoans',
  'tokenDark',
]

const nameList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string') && new Set(v).size === v.length

/** One piece changed on both devices: a list with ids entry by entry (none yet counts as empty), anything else whole. */
function mergePiece(base: unknown, mine: unknown, theirs: unknown): { value: unknown; clash: boolean } {
  if (same(mine, base)) return { value: theirs, clash: false }
  if (same(theirs, base) || same(mine, theirs)) return { value: mine, clash: false }
  if ((base === undefined || idList(base)) && idList(mine) && idList(theirs)) {
    const { list, clash } = mergeList(base ?? [], mine, theirs)
    return { value: list, clash }
  }
  return { value: mine, clash: true }
}

/**
 * Merges the GM's own things (World.gmScreen) changed on two devices since they last agreed, each
 * kind of thing on its own instead of the whole lot as one piece: a star added on the phone and a
 * margin comment written on the laptop both stay. Lists of names merge name by name (GM_SETS),
 * things kept by id entry by entry (GM_BY_ID), lists with ids entry by entry, and everything else
 * (the game clock, the touchscreen PIN, the ale price, a kit's card…) stays one piece, because its
 * parts only make sense together. A kind of thing this version doesn't know stays one piece too.
 * Where both devices changed the same piece, this device's is kept and `clash` says so.
 */
export function mergeGmScreen(base: unknown, mine: unknown, theirs: unknown): { value: unknown; clash: boolean } {
  if (same(mine, base)) return { value: theirs, clash: false }
  if (same(theirs, base) || same(mine, theirs)) return { value: mine, clash: false }
  if (!plain(base) || !plain(mine) || !plain(theirs)) return { value: mine, clash: true }
  const out: Record<string, unknown> = {}
  let clash = false
  const take = (k: string, m: { value: unknown; clash: boolean }, into = out) => {
    clash ||= m.clash
    if (m.value !== undefined) into[k] = m.value
  }
  for (const k of new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(theirs)])) {
    const [b, m, t] = [base[k], mine[k], theirs[k]]
    if (same(m, b)) take(k, { value: t, clash: false })
    else if (same(t, b) || same(m, t)) take(k, { value: m, clash: false })
    else if ((GM_SETS as readonly string[]).includes(k) && nameList(b) && nameList(m) && nameList(t)) {
      const wrap = (xs: string[]) => xs.map((id) => ({ id }))
      take(k, { value: mergeList(wrap(b), wrap(m), wrap(t)).list.map((x) => x.id), clash: false })
    } else if ((GM_BY_ID as readonly string[]).includes(k) && (b === undefined || plain(b)) && (m === undefined || plain(m)) && (t === undefined || plain(t))) {
      const [bb, mm, tt] = [b ?? {}, m ?? {}, t ?? {}] as Record<string, unknown>[]
      const entries: Record<string, unknown> = {}
      for (const id of new Set([...Object.keys(bb), ...Object.keys(mm), ...Object.keys(tt)])) take(id, mergePiece(bb[id], mm[id], tt[id]), entries)
      // An emptied list of entries that was there before stays an empty one; one never there isn't made.
      if (Object.keys(entries).length || m !== undefined || t !== undefined) out[k] = entries
    } else take(k, mergePiece(b, m, t))
  }
  return { value: out, clash }
}
