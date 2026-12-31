/**
 * Pictures from other websites in text that came out of someone else's file (LEAKS-10). A picture that
 * loads tells its website who is reading, and when, so in a starter world, a backup of a world that
 * isn't on this device, pages from another tool or a player's suggestion each one comes in as a link
 * to it, with these words as the link's title. Nothing else marks it: it is an ordinary link for
 * players, the web page and every other screen. The GM turns them back into pictures with the bar in
 * src/heldPicturesBar.tsx. Pure sums (tests/held-pictures.spec.ts).
 */
export const HELD = 'Picture from another website'

/** Words in square brackets, with a pair inside them at most. */
const WORDS = String.raw`(?:\\.|[^[\]\\]|\[(?:\\.|[^[\]\\])*\])*`
/** An address in a link or a picture: in <angle brackets>, or without spaces. */
const AT = String.raw`<[^<>\n]*>|(?:[^\s()<>\\]|\\.|\((?:[^\s()\\]|\\.)*\))+`
const TITLE = String.raw`(?:\s+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^()\\])*\)))?`
const PICTURE = new RegExp(String.raw`!\[(${WORDS})\]\(\s*(${AT})${TITLE}\s*\)`, 'g')
const BY_NAME = new RegExp(String.raw`!\[(${WORDS})\](?:\[([^[\]]*)\])?`, 'g')
const NAMED = new RegExp(String.raw`^[ >*+-]*\[((?:\\.|[^[\]\\])+)\]:\s*(${AT})`, 'gm')
/** Any web address given a name to be used by ("[1]: https://…", on the next line too), or one written in a roundabout way. */
const NAMES_WEB = /\]:[\s>]*<?(?:https:|\S*[&\\])/i
const TAG = /<img\b(?:(?:"[^"]*"|'[^']*'|[^'">])*>)?/gi
const HELD_LINK = new RegExp(String.raw`\[(${WORDS})\]\((${AT}) "${HELD}"\)`, 'g')

const bare = (at: string) => at.replace(/^<|>$/g, '')
const isWeb = (at: string) => /^https:\/\//i.test(at)
const attr = (tag: string, name: string) => {
  const m = tag.match(new RegExp(String.raw`[\s/"']${name}\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))`, 'i'))
  return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim()
}
const link = (words: string, at: string) => `[${words.trim() || 'picture'}](${/[\s()]/.test(at) ? `<${at}>` : at} "${HELD}")`

/** The web addresses a text shows pictures from. */
function shownIn(text: string) {
  const out = new Set<string>()
  for (const m of text.matchAll(PICTURE)) if (isWeb(bare(m[2]))) out.add(bare(m[2]))
  for (const m of text.matchAll(TAG)) if (isWeb(attr(m[0], 'src'))) out.add(attr(m[0], 'src'))
  return out
}

/** Stands for the "!" of a picture that may stay, while the rest are looked for (a private character, never in a word). */
const STAYS = String.fromCharCode(0xe010)
/** Stands before a link made of a picture: any "!" left in front of one ("At last!!![the mill](…)") would make it a picture again. */
const MADE = String.fromCharCode(0xe011)
/** The marks taken off again: a space between a "!" and the link after it, so the words keep it. One that is escaped already stays as it is (it was the picture's own when no other is left). */
const apart = (_raw: string, slashes: string, bangs: string) => (slashes.length % 2 && bangs.length < 2 ? `${slashes}!` : bangs ? `${slashes}${bangs} ` : slashes)

/**
 * A text with its pictures from other websites as links. `had`: the text as this world has it already,
 * whose own pictures stay. Anything that would load a picture in a way this can't read is made plain.
 */
export function holdPictures(text: string, had = ''): string {
  if (!/!\[|<img/i.test(text)) return text
  const known = shownIn(had)
  const named = new Map([...text.matchAll(NAMED)].map((m) => [m[1].trim().toLowerCase(), bare(m[2])]))
  return text
    .replace(new RegExp(`[${STAYS}${MADE}]`, 'g'), '')
    .replace(TAG, (tag) => {
      const at = attr(tag, 'src')
      if (!tag.endsWith('>')) return `&lt;${tag.slice(1)}`
      if (/^(?:asset:|data:image\/)/i.test(at) || known.has(at)) return tag
      // (its words can hold a tag of their own)
      const alt = attr(tag, 'alt').replaceAll('<', '&lt;')
      return isWeb(at) ? MADE + link(alt, at.replaceAll('<', '%3C')) : alt
    })
    .replace(PICTURE, (raw, words: string, to: string) => {
      const at = bare(to)
      if (isWeb(at) && !known.has(at)) return MADE + link(words, at)
      // An address written in a roundabout way (https&#58;//…) reads as a web address once drawn.
      return `${!isWeb(at) && /[&\\]/.test(at) ? MADE : STAYS}${raw.slice(1)}`
    })
    .replace(BY_NAME, (raw, words: string, name?: string) => {
      // `![[Page]]` is another tool's way of showing a page, not a picture from the web.
      if (/^!\[\[[^\]]*\]\]$/.test(raw)) return raw
      const at = named.get((name || words).trim().toLowerCase())
      return at === undefined ? raw : MADE + (isWeb(at) ? link(words, at) : raw.slice(1))
    })
    .replace(/!\[(?!\[[^[\]]*\]\])(?=(?:(?!\n\s*\n)[^]){0,600}?\]\()/g, `${MADE}[`)
    // With a web address named in the text, a picture not read above (one inside another's words, say) could still be of it.
    .replace(/!\[(?!\[[^[\]]*\]\])/g, (raw) => (NAMES_WEB.test(text) ? `${MADE}[` : raw))
    .replace(new RegExp(String.raw`(\\*)(!*)${MADE}`, 'g'), apart)
    .replaceAll(STAYS, '!')
}

/** The same text with what was held back shown as pictures again. */
export const showPictures = (text: string) => text.replace(HELD_LINK, (_raw, words: string, at: string) => `![${words}](${at})`)

/** How many pictures a text holds back. */
export const heldIn = (text: string | undefined) => (text?.includes(HELD) ? [...text.matchAll(HELD_LINK)].length : 0)

/** Said once something came in with pictures held back ('' with none). */
export const heldNote = (n: number) =>
  n === 0 ? '' : n === 1 ? ' One picture from another website came in as a link; the page it is on has a button to show it.' : ` ${n} pictures from other websites came in as links; the pages they are on have a button to show them.`

/** Every text in a page, a session or a whole backup, changed one by one; what isn't plain data (a file) is left as it is. */
export function eachText<T>(v: T, change: (text: string) => string): T {
  if (typeof v === 'string') return change(v) as T
  if (Array.isArray(v)) return v.map((x) => eachText(x, change)) as T
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, eachText(x, change)])) as T
  return v
}

/** How many pictures anything holds back, in all its texts. */
export function heldInAll(v: unknown): number {
  let n = 0
  eachText(v, (t) => ((n += heldIn(t)), t))
  return n
}
