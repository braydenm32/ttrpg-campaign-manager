/**
 * Merges a session's What happened written on two devices since they last agreed, line by line (sync.ts
 * mergeRows): a quick note from the phone and one from the laptop both stay. It gives nothing back when both
 * changed the same line in different ways, or the text is too long to compare: then this device's text is
 * kept and the other goes to Recently deleted, as for any other text. Pure, so it is tested without a
 * browser (tests/merge-parts.spec.ts).
 */
export function mergeLines(base: string, mine: string, theirs: string): string | undefined {
  const [B, M, T] = [base, mine, theirs].map((t) => (t.trim() ? t.trimEnd().split('\n') : []))
  const m = against(B, M)
  const t = against(B, T)
  if (!m || !t) return undefined
  const out: string[] = []
  for (let i = 0; i <= B.length; i++) {
    out.push(...together(m.added[i], t.added[i]))
    if (i === B.length) break
    if (m.kept[i] && t.kept[i]) out.push(B[i])
    // Reworded in two ways: whose words go where is not a guess to make.
    else if (!m.kept[i] && !t.kept[i] && m.added[i].join('\n') !== t.added[i].join('\n')) return undefined
  }
  return out.join('\n')
}

/** The most lines compared (every line of one against every line of the other, once the same start and end are off). */
const MOST = 1500

/** One device's text as changes to the shared one: which of its lines are still there, and what was added before each (the last is the end). */
function against(base: string[], now: string[]) {
  const kept = base.map(() => false)
  const added: string[][] = Array.from({ length: base.length + 1 }, () => [])
  let from = 0
  while (from < base.length && from < now.length && base[from] === now[from]) kept[from++] = true
  let end = 0
  while (end < base.length - from && end < now.length - from && base[base.length - 1 - end] === now[now.length - 1 - end]) kept[base.length - 1 - end++] = true
  const b = base.slice(from, base.length - end)
  const n = now.slice(from, now.length - end)
  if (b.length > MOST || n.length > MOST) return undefined
  // The longest run of lines both have, in order.
  const long = Array.from({ length: b.length + 1 }, () => new Uint16Array(n.length + 1))
  for (let i = b.length - 1; i >= 0; i--) for (let j = n.length - 1; j >= 0; j--) long[i][j] = b[i] === n[j] ? long[i + 1][j + 1] + 1 : Math.max(long[i + 1][j], long[i][j + 1])
  let i = 0
  let j = 0
  // What was written in place of a line that went stands where that line stood.
  let at = 0
  while (i < b.length || j < n.length) {
    if (i < b.length && j < n.length && b[i] === n[j]) {
      kept[from + i] = true
      i++
      j++
      at = i
    } else if (j < n.length && (i >= b.length || long[i][j + 1] >= long[i + 1][j])) added[from + at].push(n[j++])
    else i++
  }
  return { kept, added }
}

const timeOf = (line: string) => {
  const m = line.match(/^\s*[-*]\s+(\d{1,2}):(\d{2})\b/)
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined
}

/** Lines both added in one place: a line both have once, and lines that all start with the time in the order of the clock. */
function together(mine: string[], theirs: string[]) {
  const left = [...mine]
  const news = theirs.filter((line) => {
    const i = left.indexOf(line)
    if (i < 0) return true
    left.splice(i, 1)
    return false
  })
  if (!mine.length || !news.length) return [...mine, ...news]
  const inOrder = (lines: string[]) => lines.every((l, i) => timeOf(l) !== undefined && (!i || timeOf(lines[i - 1])! <= timeOf(l)!))
  if (!inOrder(mine) || !inOrder(news)) return [...mine, ...news]
  const out: string[] = []
  const rest = [...news]
  for (const line of mine) {
    while (rest.length && timeOf(rest[0])! < timeOf(line)!) out.push(rest.shift()!)
    out.push(line)
  }
  return [...out, ...rest]
}
