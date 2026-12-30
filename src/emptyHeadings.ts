import { marked, type Token, type Tokens } from 'marked'

/**
 * A page's text as readers and players get it, without the headings that have nothing under them (the
 * owner's answer to digest 2's 3.1, WORLDBUILDING-10 and 11): a page made from a template would show a
 * row of bare headings, and a heading over a passage they don't get ("Rumours") would tell them there is
 * something. Give it the text AFTER the secret passages are taken out.
 *
 * A heading stays while anything is under it: words, a picture, a list, a table, a line, or a smaller
 * heading that has something under it. A comment (<!-- … -->) or a bullet with no words is nothing.
 * Only the heading's own line goes; every other character is given back as it was. The writer always sees
 * them all. Not for a story's chapters ("The End" is a chapter's own last line), words typed for a
 * handout ("KEEP OUT") or a player's own writing.
 */
export function withoutEmptyHeadings(text: string): string {
  if (!/^[ \t]{0,3}#{1,6}(?:[ \t]|$)|^[ \t]{0,3}(?:=+|-+)[ \t]*$/m.test(text)) return text
  let tokens: Token[]
  try {
    tokens = marked.lexer(text)
  } catch {
    return text
  }
  const drop = new Set<number>()
  tokens.forEach((t, i) => {
    if (t.type !== 'heading') return
    const level = (t as Tokens.Heading).depth
    for (let j = i + 1; j < tokens.length; j++) {
      const n = tokens[j]
      if (n.type === 'heading' && (n as Tokens.Heading).depth <= level) break
      if (n.type !== 'heading' && says(n)) return
    }
    drop.add(i)
  })
  if (!drop.size) return text
  return tokens.map((t, i) => (drop.has(i) ? '\n' : t.raw)).join('')
}

/** Whether a block shows a reader anything. */
function says(t: Token): boolean {
  switch (t.type) {
    case 'space':
    case 'def':
      return false
    case 'html':
      // Tags and comments alone show nothing (a passage's box counts by what is in it: that is a block of its own).
      return /\S/.test(
        t.raw
          .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
          .replace(/<(?!img\b)[^<>]*>/gi, ''),
      )
    case 'list':
      return (t as Tokens.List).items.some((i) => i.tokens.some(says))
    case 'text':
    case 'paragraph':
      return /\S/.test(t.raw.replace(/<!--[\s\S]*?(?:-->|$)/g, ''))
    default:
      return true
  }
}
