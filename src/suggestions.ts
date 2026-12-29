import { CLOSER, readOpener } from './secretText'

/**
 * Players' suggested edits, put into the GM's page. A player suggests a change to their own copy of
 * a page, which has no secret passages in it (the server took them out). So the suggestion can't
 * simply replace the GM's text: that would wipe every ":::gm" and ":::for" passage. Instead the
 * change is worked out line by line (what the player saw against what they sent), and only those
 * lines change in the GM's text, found by matching the player's lines with the GM's open lines.
 * Lines inside a secret passage are never matched, so they're never changed or removed, and new
 * lines never land inside one. A change whose lines can't be found (the GM has since rewritten
 * them, say) is left out and reported, for the GM to make by hand.
 * No screen code here, so tests can run it directly.
 */

export type DiffOp = { kind: 'same' | 'del' | 'add'; text: string }

/** A change: the player's lines from..to (of what they saw) became `lines`. */
export interface Hunk {
  from: number
  to: number
  removed: string[]
  lines: string[]
}

export const linesOf = (t: string) => (t ? t.split(/\r\n?|\n/) : [])

/** The longest run of matching lines, as same/del/add steps from a to b. */
export function diffLines(a: string[], b: string[]): DiffOp[] {
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }
  const head: DiffOp[] = a.slice(0, start).map((text) => ({ kind: 'same', text }))
  const tail: DiffOp[] = a.slice(endA).map((text) => ({ kind: 'same', text }))
  const x = a.slice(start, endA)
  const y = b.slice(start, endB)
  const n = x.length
  const m = y.length
  let mid: DiffOp[]
  if (!n || !m || n * m > 4_000_000) {
    // Nothing to match (or too much to compare line by line): the middle is all changed.
    mid = [...x.map((text) => ({ kind: 'del' as const, text })), ...y.map((text) => ({ kind: 'add' as const, text }))]
  } else {
    // lcs[i][j]: the longest match of x[i..] and y[j..].
    const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = x[i] === y[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
    mid = []
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (x[i] === y[j]) {
        mid.push({ kind: 'same', text: x[i++] })
        j++
      } else if (lcs[i + 1][j] >= lcs[i][j + 1]) mid.push({ kind: 'del', text: x[i++] })
      else mid.push({ kind: 'add', text: y[j++] })
    }
    while (i < n) mid.push({ kind: 'del', text: x[i++] })
    while (j < m) mid.push({ kind: 'add', text: y[j++] })
  }
  return [...head, ...mid, ...tail]
}

/** The changes between what the player saw and what they sent. */
export function hunksOf(ops: DiffOp[]): Hunk[] {
  const out: Hunk[] = []
  let at = 0
  let cur: Hunk | null = null
  for (const op of ops) {
    if (op.kind === 'same') {
      if (cur) out.push(cur)
      cur = null
      at++
      continue
    }
    cur ??= { from: at, to: at, removed: [], lines: [] }
    if (op.kind === 'del') {
      cur.removed.push(op.text)
      cur.to = ++at
    } else cur.lines.push(op.text)
  }
  if (cur) out.push(cur)
  return out
}

/** Which of the GM's lines are open text players get as written: not a passage's marker, not inside one. */
export function openLines(lines: string[]): boolean[] {
  const out: boolean[] = []
  let depth = 0
  for (const line of lines) {
    const opener = readOpener(line)
    if (depth > 0) {
      if (CLOSER.test(line)) depth--
      else if (opener && opener.one === undefined) depth++
      out.push(false)
      continue
    }
    if (opener) {
      if (opener.one === undefined) depth = 1
      out.push(false)
      continue
    }
    out.push(true)
  }
  return out
}

export interface Merged {
  text: string
  /** Changes made. */
  applied: number
  /** Changes left out: their lines aren't in the GM's open text as the player saw them. */
  missed: Hunk[]
}

/**
 * The GM's text with the player's changes made in it. `base` is what the player saw, `proposed`
 * what they sent, `gm` the GM's text now (secret passages and all).
 */
export function mergeSuggestion(gm: string, base: string, proposed: string): Merged {
  const gmLines = linesOf(gm)
  const baseLines = linesOf(base)
  const hunks = hunksOf(diffLines(baseLines, linesOf(proposed)))
  if (!hunks.length) return { text: gm, applied: 0, missed: [] }
  // The player's lines matched to the GM's open lines (never to a line in a secret passage).
  const open = openLines(gmLines)
  const openIdx = gmLines.map((_, i) => i).filter((i) => open[i])
  const where: number[] = new Array(baseLines.length).fill(-1)
  let b = 0
  let g = 0
  for (const op of diffLines(baseLines, openIdx.map((i) => gmLines[i]))) {
    if (op.kind === 'same') where[b++] = openIdx[g++]
    else if (op.kind === 'del') b++
    else g++
  }
  const drop = new Set<number>()
  const before = new Map<number, string[]>()
  const put = (at: number, lines: string[]) => before.set(at, [...(before.get(at) ?? []), ...lines])
  const missed: Hunk[] = []
  let applied = 0
  for (const h of hunks) {
    if (h.to > h.from) {
      const hit = where.slice(h.from, h.to)
      if (hit.some((i) => i < 0)) {
        // Lines only taken out: take out the ones found, and hand back the rest.
        if (!h.lines.length && hit.some((i) => i >= 0)) {
          hit.forEach((i) => i >= 0 && drop.add(i))
          missed.push({ ...h, removed: h.removed.filter((_, k) => hit[k] < 0) })
          applied++
        } else missed.push(h)
        continue
      }
      hit.forEach((i) => drop.add(i))
      if (h.lines.length) put(hit[0], h.lines)
      applied++
      continue
    }
    // New lines only: just after the line the player had above them, else just before the one below.
    let at = -1
    if (h.from > 0 && where[h.from - 1] >= 0) at = where[h.from - 1] + 1
    else if (h.from < baseLines.length && where[h.from] >= 0) at = where[h.from]
    else if (!baseLines.length || baseLines.every((l) => !l.trim())) at = gmLines.length
    if (at < 0) {
      missed.push(h)
      continue
    }
    put(at, h.lines)
    applied++
  }
  const out: string[] = []
  for (let i = 0; i <= gmLines.length; i++) {
    const added = before.get(i) ?? []
    out.push(...added)
    // The GM left a blank line before a secret passage and the new lines landed in between: the player
    // couldn't see the passage, so the blank line is put back for them (LIVE-10).
    if (added.length && added[added.length - 1].trim() && i > 0 && i < gmLines.length && !gmLines[i - 1].trim() && readOpener(gmLines[i])) out.push('')
    if (i < gmLines.length && !drop.has(i)) out.push(gmLines[i])
  }
  return { text: out.join('\n'), applied, missed }
}

/**
 * A suggestion's text without pictures its player's copy didn't already have: a picture named in a
 * page's text goes to every player who can read it, so a player who somehow knew a GM-only
 * picture's id could otherwise get it sent to everyone by suggesting it. Pictures already on the
 * page stay; any other one is left out (its words, for a link, stay).
 */
export function withoutNewPictures(text: string, had = '') {
  const known = new Set([...had.matchAll(/asset:([0-9a-fA-F-]{36})/g)].map((m) => m[1].toLowerCase()))
  return text
    .replace(/(!?)\[([^\]]*)\]\(asset:([0-9a-fA-F-]{36})\)/g, (raw, bang: string, words: string, id: string) => (known.has(id.toLowerCase()) ? raw : bang ? '' : words))
    .replace(/asset:([0-9a-fA-F-]{36})/g, (raw, id: string) => (known.has(id.toLowerCase()) ? raw : ''))
}
