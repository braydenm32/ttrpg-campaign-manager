import type { GmScreen } from '../db'
import { liftTurn } from '../pictureLayerList'
import type { Told } from './mergeLectern'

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

/** A part of a map without which picture was painted from it for players (the fog's): that is no change of the map. */
export const unpainted = (part: string, v: unknown) => (part === 'fog' && plain(v) ? { ...v, imageId: undefined, renderedFrom: undefined } : v)

/**
 * A map's fog changed on both devices. Which picture was painted from it (`imageId`, `renderedFrom`) is no change
 * of the fog: a device that only painted takes the other's fog, whole, and paints again (`renderedFrom` then
 * names no picture, and src/pictureSettle.ts makes it before anything is sent); anything else both changed is a
 * clash, and this device's fog is kept with its picture.
 */
export function mergeFog(base: unknown, mine: unknown, theirs: unknown): { value: unknown; clash: boolean } {
  const bare = (v: unknown) => unpainted('fog', v)
  if (plain(mine) && plain(theirs) && same(bare(mine), bare(base))) return { value: theirs.imageId === mine.imageId ? { ...theirs, renderedFrom: 'merged' } : theirs, clash: false }
  return { value: mine, clash: !same(bare(theirs), bare(base)) && !same(bare(theirs), bare(mine)) }
}

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * Merges a list changed on both devices entry by entry (by id): an entry added on either side is
 * kept, one deleted on one side and untouched on the other goes, and an entry changed on both
 * sides keeps this device's version (a clash). One side's deletion never wins over the other's edit.
 * The order follows whichever side reordered it (this device's, when both did). `both`: how an entry changed
 * (or deleted) on both sides is put together instead, for a list whose entries have parts of their own.
 */
export function mergeList(base: Item[], mine: Item[], theirs: Item[], both?: (b: Item | undefined, m: Item | undefined, t: Item | undefined) => { value: Item | undefined; clash: boolean }) {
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
    if (both) {
      const put = both(b, m, t)
      clash ||= put.clash
      return put.value
    }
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
 * The pictures laid over one map (gmScreen.pictureLayers), changed on both devices: a layer both touched is
 * merged part by part, so a new name on one never puts back “players see it” that the other took off.
 * Who sees it is a part like the rest where only one side changed it (a layer shown on one device and
 * renamed on the other is shown); where nothing says which of the two came later (both added it, or one
 * deleted it while the other changed it) GM only wins: a secret is never brought back by a merge. `say` hears
 * of every layer both touched and one of them showed or hid (or deleted), with what it is now. Whether players can
 * lift one (`lift`) goes the same way, and never stays on one that is GM only after the merge, nor on one ticked on
 * one device and given another name on the other: players read the name.
 */
function mergePictures(mapId: string, base: unknown, mine: unknown, theirs: unknown, say?: Told): { value: unknown; clash: boolean } {
  if (!(base === undefined || idList(base)) || !(mine === undefined || idList(mine)) || !(theirs === undefined || idList(theirs))) return mergePiece(base, mine, theirs)
  const { list, clash } = mergeList(base ?? [], mine ?? [], theirs ?? [], (b, m, t) => {
    const tell = (l: Item) => void say?.layers.set(`${mapId}/${l.id}`, { mapId, name: String(l.name ?? ''), players: l.players === true })
    if (!m || !t) {
      const left = { ...(m ?? t)! }
      delete left.players
      delete left.lift
      tell(left)
      return { value: left, clash: false }
    }
    const out: Item = { ...t }
    let clash = false
    for (const k of new Set([...Object.keys(b ?? {}), ...Object.keys(m), ...Object.keys(t)])) {
      let v = same(m[k], b?.[k]) ? t[k] : m[k]
      if (!same(m[k], b?.[k]) && !same(t[k], b?.[k]) && !same(m[k], t[k])) clash = true
      if ((k === 'players' || k === 'lift') && !b) v = m[k] === true && t[k] === true ? true : undefined
      if (v === undefined) delete out[k]
      else out[k] = v
    }
    // (the GM who ticked it looked over the name it had there: under one given on the other device it would go to players with nobody asked)
    const ticked = (x: Item) => x.lift === true && b?.lift !== true
    const unseen = (by: Item, other: Item) => ticked(by) && !same(other.name, b?.name) && !same(other.name, by.name)
    if (out.players !== true || (b && (unseen(m, t) || unseen(t, m)))) delete out.lift
    if (!same(m.players, t.players)) tell(out)
    return { value: out, clash }
  })
  return { value: list.length ? list : undefined, clash }
}

type Turns = Record<string, { n: number; players: boolean }>
const turnsOf = (v: unknown): Turns =>
  Object.fromEntries(Object.entries(plain(v) ? v : {}).flatMap(([id, t]) => (plain(t) && typeof t.n === 'number' && Number.isFinite(t.n) ? [[id, { n: t.n, players: t.players === true }]] : [])))
/** Of two devices' counts (GmScreen.pictureTurns) the later for each layer; as many on both: GM only. */
function laterTurns(mine: unknown, theirs: unknown): Turns {
  const out = turnsOf(theirs)
  for (const [id, m] of Object.entries(turnsOf(mine))) if (!out[id] || m.n > out[id].n || (m.n === out[id].n && !m.players)) out[id] = m
  return out
}

/**
 * Who sees each picture over a map, once another device's world has come down and been merged (`merged`): a layer
 * this device made GM only, or deleted, is not shown again by a device that sent its list in the same moment
 * without having seen that (its count is behind: GmScreen.pictureTurns); one this device showed is shown still.
 * Gives back `merged` itself when there was nothing to put back; `say` hears of each layer there was.
 */
export function whoSees(mine: unknown, theirs: unknown, merged: unknown, say?: Told): unknown {
  if (!plain(merged) || !plain(mine)) return merged
  const [m, t] = [turnsOf(mine.pictureTurns), turnsOf(plain(theirs) ? theirs.pictureTurns : undefined)]
  const turns = laterTurns(merged.pictureTurns, m)
  let changed = false
  /** “Players can lift this” taken off here and back on by a device that hadn't seen that: off still. (One ticked here that is lost that way is ticked again by the GM: not liftable is the safe side.) */
  const liftAgain = (l: Item): Item => {
    const ours = m[liftTurn(l.id)]
    if (l.lift !== true || !ours || ours.players || ours.n <= (t[liftTurn(l.id)]?.n ?? 0)) return l
    changed = true
    const { lift: _l, ...rest } = l
    return rest
  }
  const lists: Record<string, unknown> = {}
  for (const [mapId, list] of Object.entries(plain(merged.pictureLayers) ? merged.pictureLayers : {})) {
    lists[mapId] = !idList(list)
      ? list
      : list.map((l) => {
          const [ours, seen] = [m[l.id], t[l.id]?.n ?? 0]
          if (!ours || ours.n <= seen || ours.players === (l.players === true)) return liftAgain(l)
          // (shown here once and nothing done there since: shown. Any other: GM only wins.)
          if (ours.players && ours.n !== seen + 1) return liftAgain(l)
          changed = true
          const { players: _p, lift: _l, ...rest } = l
          say?.layers.set(`${mapId}/${l.id}`, { mapId, name: String(l.name ?? ''), players: ours.players })
          return ours.players ? { ...rest, players: true } : rest
        })
    // The count says what the list says, or a device would go by what was decided against.
    if (idList(lists[mapId]))
      for (const l of lists[mapId])
        for (const [key, now] of [[l.id, l.players === true], [liftTurn(l.id), l.lift === true]] as const) if (turns[key] && turns[key].players !== now) turns[key] = { n: turns[key].n + 1, players: now }
  }
  if (!changed && same(turns, turnsOf(merged.pictureTurns))) return merged
  return { ...merged, ...(changed ? { pictureLayers: lists } : {}), pictureTurns: turns }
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
export function mergeGmScreen(base: unknown, mine: unknown, theirs: unknown, say?: Told): { value: unknown; clash: boolean } {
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
    else if (k === 'pictureTurns') take(k, { value: laterTurns(m, t), clash: false })
    else if ((GM_SETS as readonly string[]).includes(k) && nameList(b) && nameList(m) && nameList(t)) {
      const wrap = (xs: string[]) => xs.map((id) => ({ id }))
      take(k, { value: mergeList(wrap(b), wrap(m), wrap(t)).list.map((x) => x.id), clash: false })
    } else if ((GM_BY_ID as readonly string[]).includes(k) && (b === undefined || plain(b)) && (m === undefined || plain(m)) && (t === undefined || plain(t))) {
      const [bb, mm, tt] = [b ?? {}, m ?? {}, t ?? {}] as Record<string, unknown>[]
      const entries: Record<string, unknown> = {}
      for (const id of new Set([...Object.keys(bb), ...Object.keys(mm), ...Object.keys(tt)])) take(id, k === 'pictureLayers' ? mergePictures(id, bb[id], mm[id], tt[id], say) : mergePiece(bb[id], mm[id], tt[id]), entries)
      // An emptied list of entries that was there before stays an empty one; one never there isn't made.
      if (Object.keys(entries).length || m !== undefined || t !== undefined) out[k] = entries
    } else take(k, mergePiece(b, m, t))
  }
  return { value: out, clash }
}
