/**
 * The sums behind "Tell voices apart" (src/ai/voices.ts), apart from the browser so they can be
 * checked on their own: which piece of audio each transcript line gets, grouping voice prints into
 * a given number of voices, lettering them in the order they first speak, and matching voices to
 * ones named in earlier sessions.
 *
 * A voice print is a list of numbers of unit length; two prints of the same voice point the same
 * way, so their dot product (the cosine) is close to 1.
 */

/** Lines shorter than this have too little voice in them to tell; they take a neighbour's speaker. */
export const SHORTEST_S = 0.8
/** The most of one line that is listened to (its middle). */
export const LONGEST_S = 8

export interface Span {
  start: number
  end: number
}

/**
 * The lines to listen to in a window of audio starting at `from` and `length` seconds long: those
 * whose middle falls in it, each cut to the window and to its middle LONGEST_S seconds. Too short to
 * tell, a line is left out.
 */
export function clipsIn(lines: Span[], from: number, length: number) {
  const out: { line: number; start: number; end: number }[] = []
  lines.forEach((l, i) => {
    const mid = (l.start + l.end) / 2
    if (mid < from || mid >= from + length) return
    let start = Math.max(l.start, from)
    let end = Math.min(l.end, from + length)
    if (end - start > LONGEST_S) {
      const m = (start + end) / 2
      start = m - LONGEST_S / 2
      end = m + LONGEST_S / 2
    }
    if (end - start >= SHORTEST_S) out.push({ line: i, start, end })
  })
  return out
}

export const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}

/** The average direction of some voice prints, at unit length. */
export function meanOf(vs: ArrayLike<number>[]) {
  const n = vs[0]?.length ?? 0
  const m = new Float32Array(n)
  for (const v of vs) for (let i = 0; i < n; i++) m[i] += v[i]
  let len = 0
  for (const x of m) len += x * x
  len = Math.sqrt(len) || 1
  for (let i = 0; i < n; i++) m[i] /= len
  return m
}

/** A small repeatable random number maker, so the same recording groups the same way each time. */
function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

/**
 * Groups voice prints into `k` voices (spherical k-means, started k-means++ style, best of a few
 * tries). Returns which voice each print belongs to and each voice's middle.
 */
export function groupVoices(vs: Float32Array[], k: number, tries = 6) {
  const n = vs.length
  k = Math.max(1, Math.min(k, n))
  let best: { of: number[]; centres: Float32Array[]; score: number } | undefined
  for (let t = 0; t < tries; t++) {
    const rand = rng(7919 * (t + 1))
    // k-means++: each next centre far from the ones before.
    const centres: Float32Array[] = [vs[Math.floor(rand() * n)]]
    while (centres.length < k) {
      const far = vs.map((v) => Math.max(0, 1 - Math.max(...centres.map((c) => dot(v, c)))) ** 2)
      const sum = far.reduce((a, b) => a + b, 0)
      if (!sum) break
      let r = rand() * sum
      let pick = 0
      while (pick < n - 1 && (r -= far[pick]) > 0) pick++
      centres.push(vs[pick])
    }
    let of: number[] = new Array(n).fill(0)
    for (let round = 0; round < 50; round++) {
      const next = vs.map((v) => {
        let at = 0
        let most = -Infinity
        centres.forEach((c, j) => {
          const d = dot(v, c)
          if (d > most) {
            most = d
            at = j
          }
        })
        return at
      })
      const same = round > 0 && next.every((x, i) => x === of[i])
      of = next
      for (let j = 0; j < centres.length; j++) {
        const members = vs.filter((_, i) => of[i] === j)
        if (members.length) centres[j] = meanOf(members)
      }
      if (same) break
    }
    const score = vs.reduce((s, v, i) => s + dot(v, centres[of[i]]), 0)
    if (!best || score > best.score) best = { of, centres: [...centres], score }
  }
  return { of: best!.of, centres: best!.centres }
}

/** "A", "B", … "Z", "AA". */
export const letter = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : letter(Math.floor(i / 26) - 1) + letter(i % 26))

/**
 * Letters for each line from the voice each heard line was grouped into, in the order voices first
 * speak (like AssemblyAI's), and lines too short to tell given the speaker of the nearest line in time.
 */
export function letterLines(lines: Span[], heard: { line: number; voice: number }[]) {
  const order = new Map<number, string>()
  const byLine = new Map<number, number>()
  for (const h of [...heard].sort((a, b) => lines[a.line].start - lines[b.line].start)) {
    if (!order.has(h.voice)) order.set(h.voice, letter(order.size))
    byLine.set(h.line, h.voice)
  }
  const told = [...byLine.keys()].sort((a, b) => lines[a].start - lines[b].start)
  const labels = lines.map((l, i) => {
    const v = byLine.get(i)
    if (v !== undefined) return order.get(v)
    if (!told.length) return undefined
    // The nearest line that was heard: the least time between the end of one and the start of the other.
    const gap = (j: number) => Math.max(0, lines[j].start - l.end, l.start - lines[j].end)
    let near = told[0]
    for (const j of told) if (gap(j) < gap(near)) near = j
    return order.get(byLine.get(near)!)
  })
  return { labels, letters: order }
}

/**
 * Names for voices from ones named before: the closest pairs first, each name used once, and only
 * when they are close enough to be the same person.
 */
export function matchVoices(voices: Record<string, ArrayLike<number>>, known: { name: string; v: ArrayLike<number> }[], least = 0.8) {
  const pairs: { label: string; name: string; sim: number }[] = []
  for (const [label, v] of Object.entries(voices)) for (const k of known) if (k.v.length === v.length) pairs.push({ label, name: k.name, sim: dot(v, k.v) })
  pairs.sort((a, b) => b.sim - a.sim)
  const out: Record<string, string> = {}
  const used = new Set<string>()
  for (const p of pairs) {
    if (p.sim < least) break
    if (out[p.label] || used.has(p.name)) continue
    out[p.label] = p.name
    used.add(p.name)
  }
  return out
}
