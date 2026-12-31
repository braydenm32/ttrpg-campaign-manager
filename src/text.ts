/** A session's name wherever it is listed: one whose title was emptied still says something (SESSION-40). */
export const titleOf = (s: { title: string }) => s.title.trim() || 'Untitled session'

/** Text with [[links]] as plain names and pictures from the world's files left out (for previews, search, exports and Discord). */
export const plainLinks = (text: string) =>
  asLetters(text).replace(/!\[[^\]]*\]\(asset:[^)]*\)/g, '').replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, name: string, label?: string) => label ?? name)

/**
 * Character codes ("&#x64;", "&#100;") as the letters they stand for. The formatted editor writes a
 * letter that way where it touches bold or italic words that start or end with a mark ("Bra&#x6E;**'s**"),
 * so that the Markdown reads back right; anything that reads the text as plain words (search, previews,
 * Discord) reads that letter. A code written with a backslash before it ("\&#x64;") stays as typed.
 */
export const asLetters = (text: string) =>
  text.includes('&#')
    ? text.replace(/(?<!\\)&#(?:x([0-9a-f]{1,6})|(\d{1,7}));/gi, (m, hex?: string, dec?: string) => {
        const code = hex ? parseInt(hex, 16) : Number(dec)
        return code > 0 && code < 0x110000 && !(code >= 0xd800 && code < 0xe000) ? String.fromCodePoint(code) : m
      })
    : text

/** One or two letters for a page without a picture. */
export function initials(name: string) {
  const words = name.replace(/^(the|a|an)\s+/i, '').split(/\s+/).filter(Boolean)
  return ((words[0]?.[0] ?? '') + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase() || '?'
}

/** A saved day ("2026-10-25") the way the Common Room writes dates: "Sat, 25 Oct 2026". Anything else is left as typed. */
export function showDay(iso: string) {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return iso
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}

/** The day of a moment in time, the same way. */
export const showDayOf = (at: number | string) => new Date(at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })

/** "active" as "Active" (for words that come straight from the data). */
export const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

/**
 * Lower case without accents, one letter for one ("Élodie" → "elodie"), so "elodie" typed on an
 * English keyboard finds her. It keeps the length, so a place found in it is the same place in the
 * original text.
 */
export const fold = (s: string) =>
  s.toLowerCase().replace(/[^\u0000-\u007f]/g, (ch) => {
    const plain = ch.normalize('NFD').replace(/\p{M}/gu, '')
    return plain.length === ch.length ? plain : ch
  })

/**
 * `fold`, and what a keyboard types for what the app writes: its plain apostrophe for the curly one
 * (“who's speaking” finds “Who’s speaking”), and a space for a hyphen (“coat of arms maker” finds
 * “Coat-of-arms maker”, and the other way round). For the boxes that find things by name: search,
 * the Toolbox's “Find a tool” and World settings' “Find a setting”. It keeps the length too.
 */
export const sameLetters = (s: string) => fold(s).replace(/[‘’ʼ`]/g, "'").replace(/[-‐‑–]/g, ' ')

/** Names in alphabetical order the way people expect: accents and capitals don't matter, and 2 comes before 10. */
export const nameOrder = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

/** Sorts a list by name (see nameOrder), in place, and gives it back. */
export const byName = <T extends { name: string }>(list: T[]) => list.sort((a, b) => nameOrder.compare(a.name, b.name))

/** The tags of a web page: anything else between < and > is something the writer typed. */
const WEB_TAGS = new Set(
  'a abbr address area article aside audio b base bdi bdo blockquote body br button canvas caption center cite code col colgroup data datalist dd del details dfn dialog div dl dt em embed fieldset figcaption figure font footer form frame frameset h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe img input ins kbd label legend li link main map mark marquee math menu meta meter nav nobr noembed noframes noscript object ol optgroup option output p param picture pre progress q rp rt ruby s samp script search section select slot small source span strike strong style sub summary sup svg table tbody td template textarea tfoot th thead time title tr track tt u ul var video wbr xmp'.split(' '),
)
/**
 * Words typed between < and >, as in “never once <blinked>”, which Markdown takes for a web page's tag
 * and drops. Each goes through `as` (a plain word or a few, never one with ="…" in it); real tags stay.
 */
export const typedTags = (text: string, as: (typed: string) => string) => text.replace(/<\/?([a-z][\w-]*)(?:\s[^<>="'`]*)?>/gi, (m, name: string) => (WEB_TAGS.has(name.toLowerCase()) ? m : as(m)))
