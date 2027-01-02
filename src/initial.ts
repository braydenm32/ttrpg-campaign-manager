/**
 * The first letter of a page's text, for a look that draws it in a square (Illuminated): the paragraph
 * that opens the text gets its letter in `data-initial`, and src/index.css draws the square from it. A
 * text that starts with a heading is opened by the paragraph under it. A paragraph that starts with
 * anything but a plain letter (a quotation mark, a figure, a picture, “L’Anse”) is left alone, as the
 * browser would take the mark along with the letter; so is one in another script than ours, whose letters
 * the look's face doesn't have (and whose line may start at the right). Docs: docs/notes/looks.md.
 */

/** Letters with a tail under the line, and letters with a mark over them: they are moved to stand in the middle. */
const sits = (letter: string) => {
  const apart = letter.normalize('NFD')
  if (/[\u0300-\u0315\u031a\u033d-\u0344\u0346\u034a-\u034c]/.test(apart)) return 'high'
  return /[JQ\u0316-\u0319\u031c-\u0333]/.test(apart) ? 'low' : undefined
}

export function withInitial(html: string): string {
  const t = document.createElement('template')
  t.innerHTML = html
  const first = t.content.firstElementChild
  const p = first && /^H[1-6]$/.test(first.tagName) ? first.nextElementSibling : first
  if (p?.tagName !== 'P') return html
  // The very first thing in it, however deep (a link, bold words), must be the words themselves.
  let n: Node | null = p
  while (n && n.nodeType !== Node.TEXT_NODE) n = n.firstChild
  const m = /^\s*(\p{Script=Latin}\p{M}*)(?!\p{P})/u.exec(n?.nodeValue ?? '')
  if (!m) return html
  // (drawn as a capital; ß has none of its own)
  const letter = m[1].toUpperCase()
  if ([...letter.normalize('NFC')].length > 1) return html
  const how = sits(letter)
  // Written into the text as it came, not by taking the parsed copy back: what was cleaned of anything harmful stays exactly that.
  const from = p === first ? 0 : html.indexOf('</h') + 5
  const tag = /^\s*<p(?=[\s>])/.exec(html.slice(from))
  if (!tag) return html
  const at = from + tag[0].length
  return `${html.slice(0, at)} data-initial="${letter.normalize('NFC')}"${how ? ` data-initial-sits="${how}"` : ''}${html.slice(at)}`
}
