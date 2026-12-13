/**
 * The suggestions in a JSON list that doesn't quite parse (a stray comma, or a reply cut off part
 * way): each {…} is read on its own, so one bad one doesn't lose the rest.
 */
export function salvage(text: string): unknown[] {
  const out: unknown[] = []
  let depth = 0
  let start = -1
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inString) {
      if (c === '\\') i++
      else if (c === '"') inString = false
    } else if (c === '"') inString = true
    else if (c === '{' && depth++ === 0) start = i
    else if (c === '}' && depth > 0 && --depth === 0) {
      try {
        out.push(JSON.parse(text.slice(start, i + 1)))
      } catch {
        // Not readable on its own either: skip just this one.
      }
    }
  }
  return out
}
