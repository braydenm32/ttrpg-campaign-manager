/** A line at the top of a plan, above what is written there: what the GM wants to see first (JOURNEYS-37, SESSION-30). */
export const atTheTop = (notes: string, line: string) => (notes.trim() ? `${line}\n${/^\s*[-*] /.test(notes) ? '' : '\n'}${notes.trimStart()}` : line)

/** Takes that line out again, the first of exactly these words. */
export function offTheTop(notes: string, line: string) {
  const lines = notes.split('\n')
  const at = lines.indexOf(line)
  if (at < 0) return notes
  lines.splice(at, 1)
  // The empty line it was set apart by.
  if (at === 0 && lines[0] === '') lines.shift()
  return lines.join('\n')
}
