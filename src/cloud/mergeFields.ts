/**
 * Merges a page's details (HP, AC, level…) changed on two devices since they last agreed, detail by
 * detail rather than all of them as one piece. A GM's tracker writing a character's hit points and
 * the player changing another detail on their phone both survive. Where both changed the same
 * detail, this device's value is kept (hit points apart, which add up: bothHits) and it counts as a clash (the other version goes in the
 * page's History). Details have no ids, so they're matched by name (the first “HP”, the second “HP”…).
 */

export interface Detail {
  key: string
  value: string
  gm?: boolean
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Each detail's name, lower case, with how many of that name came before it. */
function named(list: Detail[]) {
  const seen = new Map<string, number>()
  return list.map((d) => {
    const k = d.key.trim().toLowerCase()
    const n = seen.get(k) ?? 0
    seen.set(k, n + 1)
    return `${k}#${n}`
  })
}

export const isDetailList = (v: unknown): v is Detail[] => Array.isArray(v) && v.every((d) => !!d && typeof d === 'object' && typeof (d as Detail).key === 'string' && typeof (d as Detail).value === 'string')

/** Hit points as a page writes them, “9 / 13”, or a lone “13” (nobody hurt yet): the number now, the most, and the words around them. */
function hitPoints(d: Detail) {
  if (d.gm || !/^(hp|hit points|health)/i.test(d.key.trim())) return undefined
  const m = d.value.match(/(\d+)(\s*(?:\/|of|out of)\s*(\d+))?/i)
  return m ? { now: Number(m[1]), most: Number(m[3] ?? m[1]), pair: !!m[2], around: d.value.replace(m[0], '#'), put: (n: number) => d.value.replace(m[0], `${n}${m[2] ?? ''}`) } : undefined
}

/**
 * Hit points changed on both devices, with nothing else in the detail touched: both count (a hit here and
 * a hit there, or a player's healing), the same sum the fight itself makes (src/cloud/mergeLectern.ts). The
 * same number on both is two hits as well: 5 here and 5 there is 10. This device's own change is never what
 * it is added to: src/cloud/ownSends.ts tells the two apart before anything is merged.
 */
function bothHits(b: Detail | undefined, m: Detail, t: Detail | undefined): Detail | undefined {
  const [B, M, T] = [b, m, t].map((d) => (d ? hitPoints(d) : undefined))
  if (!B || !M || !T || !M.pair || !T.pair || M.most !== T.most || B.most !== M.most || B.around !== M.around || M.around !== T.around) return undefined
  return { ...m, value: M.put(Math.min(Math.max(M.most, B.now, M.now, T.now), Math.max(0, M.now + T.now - B.now))) }
}

export function mergeFields(base: Detail[], mine: Detail[], theirs: Detail[]): { value: Detail[]; clash: boolean } {
  const ids = { b: named(base), m: named(mine), t: named(theirs) }
  const B = new Map(ids.b.map((id, i) => [id, base[i]]))
  const M = new Map(ids.m.map((id, i) => [id, mine[i]]))
  const T = new Map(ids.t.map((id, i) => [id, theirs[i]]))
  let clash = false
  const pick = (id: string): Detail | undefined => {
    const b = B.get(id)
    const m = M.get(id)
    const t = T.get(id)
    if (same(m, b)) return t
    if (same(t, b)) return m
    // Both changed it: removed here but changed there keeps theirs (nothing is lost); otherwise this device's.
    if (!m) return t
    const hits = bothHits(b, m, t)
    if (hits) return hits
    if (same(m, t)) return m
    clash = true
    return m
  }
  // This device's order, with details new on the other device slotted in after the one before them there.
  const order = [...ids.m]
  ids.t.forEach((id, i) => {
    if (order.includes(id) || B.has(id)) return
    const after = i ? order.indexOf(ids.t[i - 1]) : -1
    order.splice(after + 1, 0, id)
  })
  // A detail this device removed that the other one changed comes back (where it stood there).
  for (const id of ids.t) if (!order.includes(id) && B.has(id) && !same(T.get(id), B.get(id))) order.push(id)
  const value = order.flatMap((id) => {
    const d = pick(id)
    return d ? [d] : []
  })
  return { value, clash }
}
