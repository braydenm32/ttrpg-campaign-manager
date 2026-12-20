import { CLOSER, readOpener } from '../secretText'
import { linesOf } from '../suggestions'
import { plainLinks } from '../text'

/**
 * Suggest an edit in plain words (PLAYERS-2): a player picks a part of the page (by its headings) and
 * writes what should change or be added, and the words go in at the end of that part. What travels is
 * still the page's text before and after (`SuggestedPage.base` and `body`), so the GM's review, its red
 * and green lines and the merge into the GM's page (src/suggestions.ts) work as they always did.
 */

export interface PagePart {
  /** What the part is called: its heading in plain words, or '' for the words before the first heading. */
  title: string
  /** Its lines, from its heading (or the top) up to the next heading: [start, end). */
  start: number
  end: number
}

const HEADING = /^#{1,6}\s+(.*)$/

/** A heading's words without the marks round them: "## **The [[Gull|inn]]**" is "The inn". */
const plainHeading = (line: string) => plainLinks(line.replace(HEADING, '$1')).replace(/[*_`~]/g, '').replace(/\s+/g, ' ').trim()

/** The page's parts, split at headings that aren't inside a passage (`:::`), as the player's copy has them. */
export function partsOf(body: string): PagePart[] {
  const lines = linesOf(body)
  const parts: PagePart[] = []
  let depth = 0
  let start = 0
  let title = ''
  lines.forEach((line, i) => {
    const opener = readOpener(line)
    if (depth > 0) {
      if (CLOSER.test(line)) depth--
      else if (opener && opener.one === undefined) depth++
      return
    }
    if (opener) {
      if (opener.one === undefined) depth = 1
      return
    }
    if (!HEADING.test(line)) return
    if (i > start || title) parts.push({ title, start, end: i })
    start = i
    title = plainHeading(line) || 'A part with no name'
  })
  if (lines.length > start || title) parts.push({ title, start, end: lines.length })
  // The words before the first heading, if there are any; a page with no headings is one part.
  return parts.filter((p) => p.title || lines.slice(p.start, p.end).some((l) => l.trim()))
}

/** A part's words to quote to the player: no heading marks, no passage markers, links as their names. */
export function partWords(body: string, part: PagePart) {
  return linesOf(body)
    .slice(part.start, part.end)
    .filter((l, i) => !(i === 0 && part.title && HEADING.test(l)))
    .filter((l) => !readOpener(l) && !CLOSER.test(l))
    .map((l) => plainLinks(l).replace(/^#{1,6}\s+/, '').replace(/^>\s?/, '').replace(/^[-*]\s+/, '• ').replace(/(\*\*|__|\*|_|`)(\S(?:.*?\S)?)\1/g, '$2'))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * The page's text with the player's words added at the end of a part (after its last line that has
 * anything on it), a blank line before them and after. No part (or one that isn't there): at the end.
 * Never inside a passage: where the part ends with one still open, the words go at the very end.
 */
export function addToPart(body: string, words: string, part?: PagePart) {
  const lines = linesOf(body)
  const add = linesOf(words.trim())
  if (!add.length) return body
  let at = lines.length
  if (part && part.end <= lines.length) {
    at = part.end
    while (at > part.start + 1 && !lines[at - 1].trim()) at--
    if (at === part.start && !lines[at]?.trim()) at = part.start
    // Open passages at that point: count them from the top, as partsOf does.
    let depth = 0
    for (let i = 0; i < at; i++) {
      const opener = readOpener(lines[i])
      if (depth > 0) {
        if (CLOSER.test(lines[i])) depth--
        else if (opener && opener.one === undefined) depth++
      } else if (opener && opener.one === undefined) depth = 1
    }
    if (depth > 0) at = lines.length
  }
  const before = lines.slice(0, at)
  const after = lines.slice(at)
  const gapBefore = before.length && before[before.length - 1].trim() ? [''] : []
  const gapAfter = after.length && after[0].trim() ? [''] : []
  return [...before, ...gapBefore, ...add, ...gapAfter, ...after].join('\n')
}
