/**
 * The one matcher of the app's finders (the owner's 6a, December 2026): the top search (Ctrl K),
 * World settings' “Find a setting”, the Toolbox's “Find a tool” and the Lectern's “Find a panel or
 * page…”. What is typed is read with `sameLetters` (accents, capitals, either apostrophe, a hyphen
 * is a space), each word typed has to begin a word of the text (“layers” never finds Players), the
 * words may come in any order, and a word of five letters or more forgives one slip: a letter wrong,
 * missing, extra or two swapped, never the first (“initative”, “calender”); a word of four, only two
 * letters swapped (“sbae”) or a letter too many (“fogg”).
 *
 * The thing asked for comes first: its exact name, then a name that starts with it, then a name with
 * a word that starts with it, then names with every word, then the rest of its words, and only then
 * what matched by forgiving a slip (`rankOf`).
 *
 * Plain sums, no React. `prepared` texts are made once (search keeps them per change of the world,
 * SPEED-3) and read again on every key.
 */
import { sameLetters } from './text'

/** A text as the matcher reads it: folded, and the place each of its words starts. */
export interface Folded {
  text: string
  words: string[]
}

/** Folds a text once, for matching it again and again. */
export function folded(text: string | undefined): Folded {
  const t = sameLetters(text ?? '')
  return { text: t, words: t.split(/[^\p{L}\p{N}']+/u).filter(Boolean) }
}

/** What was typed, read once per key. */
export interface Query {
  /** The whole of it, folded, with single spaces. */
  q: string
  /** Its words, each once. */
  words: string[]
}

export function readQuery(query: string): Query {
  const q = sameLetters(query).trim().replace(/\s+/g, ' ')
  return { q, words: [...new Set(q.split(/[^\p{L}\p{N}']+/u).filter(Boolean))] }
}

/** Whether a word of the text starts with what was typed (“fog” in “fog of war”, “card” in “x-card”). */
export function startsWord(text: string, q: string) {
  for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + 1)) if (i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1])) return true
  return false
}

/** One slip between two words: a letter wrong, missing or extra, or two side by side swapped. */
export function oneSlip(a: string, b: string) {
  if (a === b) return true
  const la = a.length
  const lb = b.length
  if (Math.abs(la - lb) > 1) return false
  let i = 0
  while (i < la && i < lb && a[i] === b[i]) i++
  if (la === lb) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1)
}

/**
 * Whether a typed word is a word of the text with one slip, or the start of one (typing on:
 * “initat” is on its way to “initiative”). The first letter must always be right (“layers” is never
 * “players”), a word of four letters may only have two letters swapped or one too many (“sbae” is
 * “sabe” and “fogg” is “fog”, but “date” is never “data”), and shorter words are taken as they are.
 */
export function nearWord(words: string[], w: string) {
  if (w.length < 4) return false
  if (w.length === 4) return words.some((t) => t[0] === w[0] && (t.length === 3 ? oneSlip(w, t) : t.length === 4 && [...w].sort().join('') === [...t].sort().join('') && oneSlip(w, t)))
  return words.some((t) => {
    if (t[0] !== w[0]) return false
    if (oneSlip(w, t)) return true
    // The start of a longer word, with one slip in what was typed so far.
    if (t.length > w.length) for (const n of [w.length - 1, w.length, w.length + 1]) if (oneSlip(w, t.slice(0, n))) return true
    return false
  })
}

/** Whether every word typed begins a word of the texts (each in any of them, in any order). */
export function everyWord(q: Query, texts: Folded[]) {
  return q.words.length > 0 && q.words.every((w) => texts.some((t) => startsWord(t.text, w)))
}

/** The same, forgiving one slip in each word that isn't found as it was typed. */
export function everyWordNear(q: Query, texts: Folded[]) {
  return q.words.length > 0 && q.words.every((w) => texts.some((t) => startsWord(t.text, w)) || texts.some((t) => nearWord(t.words, w)))
}

/** How well a thing matches, from its names (the first its own) and the rest of its words. */
export const RANK = {
  /** A name is exactly what was typed. */
  exact: 100,
  /** A name starts with it. */
  starts: 90,
  /** A word of a name starts with it (“doors” in “Open and shut doors on a map”). */
  word: 80,
  /** Every word typed begins a word of the names. */
  names: 72,
  /** Every word typed begins a word of the names or the other words. */
  any: 65,
  /** Only with one slip forgiven in a word, every word in the names (“fogg” for Fog of war). */
  nearName: 42,
  /** Only with one slip forgiven in a word. */
  near: 40,
} as const

/** The rank a thing gets for what was typed (0: no match). */
export function rankOf(q: Query, names: Folded[], more?: Folded): number {
  if (!q.q) return 0
  if (names.some((n) => n.text === q.q)) return RANK.exact
  if (names.some((n) => n.text.startsWith(q.q))) return RANK.starts
  if (names.some((n) => startsWord(n.text, q.q))) return RANK.word
  if (everyWord(q, names)) return RANK.names
  const all = more ? [...names, more] : names
  if (everyWord(q, all)) return RANK.any
  if (everyWordNear(q, names)) return RANK.nearName
  if (everyWordNear(q, all)) return RANK.near
  return 0
}

/** Whether a text matches at all: the plain test for a list that only narrows (panels, settings, tools). */
export function matches(query: string, ...texts: string[]) {
  const q = readQuery(query)
  return !q.q || rankOf(q, [], folded(texts.join(' '))) > 0
}

/** Pages by their names (a name or a nickname), best first: the box that finds a page (the Lectern's). */
export function pagesNamed<T extends { name: string; aliases?: string[] }>(query: string, pages: T[]): T[] {
  const q = readQuery(query)
  if (!q.q) return []
  return pages
    .map((p) => {
      const names = [p.name, ...(p.aliases ?? [])].map((n) => folded(n))
      // A name with the letters inside it (“ford” in Cinderford) still counts, after the rest.
      const rank = rankOf(q, names) || (names.some((n) => n.text.includes(q.q)) ? RANK.near + 1 : 0)
      return { p, rank }
    })
    .filter((x) => x.rank > 0)
    .sort((a, b) => b.rank - a.rank || a.p.name.localeCompare(b.p.name))
    .map((x) => x.p)
}

/** What the words of a page are read from, when none of the names has them. */
interface Said {
  name: string
  aliases?: string[]
  summary?: string
  body?: string
  gmNotes?: string
  tags?: string[]
  fields?: { key: string; value: string }[]
  type?: string
  template?: boolean
}
interface Told<T> {
  p: T
  /** What it is, in a line: its summary, details and tags. */
  first: Folded
  /** And the rest of what is written on it. */
  all: Folded
}
const toldBy = new WeakMap<object, Told<Said>[]>()
/** Small words of a question, which say nothing about the page meant (“who sells ink”). */
const ASKING = new Set(['who', 'whos', "who's", 'what', 'which', 'where', 'is', 'are', 'was', 'the', 'a', 'an', 'of', 'with', 'that', 'has', 'does', 'do', 'and', 'in', 'at', 'for'])

/**
 * Pages by what they are, not what they are called (JOURNEYS-6, at the table): “headman”, “glass cutter”,
 * “one arm”, “who sells ink”. Every word has to begin a word of the page; one that says it in its summary,
 * details or tags comes before one that says it further down, and people come first. `said` is the passage
 * the words were found in, when it isn't the summary. The pages' words are folded once per list (a WeakMap on
 * the array, which must not be changed in place), and only when no name was found.
 */
export function pagesLike<T extends Said>(query: string, pages: T[], most = 6): { p: T; said?: string }[] {
  const all = readQuery(query).words
  const words = all.filter((w) => !ASKING.has(w)).map((w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
  // One word of three letters is on its way to something longer: half the world would answer.
  if (!words.length || (all.length < 2 && words[0].length < 4)) return []
  let ready = toldBy.get(pages) as Told<T>[] | undefined
  if (!ready) {
    ready = pages
      .filter((p) => !p.template)
      .map((p) => {
        const first = [p.summary, ...(p.tags ?? []), ...(p.fields ?? []).map((f) => `${f.key} ${f.value}`)].filter(Boolean).join('\n')
        return { p, first: folded(first), all: folded([p.name, first, p.body, p.gmNotes].filter(Boolean).join('\n')) }
      })
    toldBy.set(pages, ready as Told<Said>[])
  }
  const has = (t: Folded) => words.every((w) => startsWord(t.text, w))
  const person = (p: T) => (p.type === 'npc' || p.type === 'pc' ? 1 : 0)
  return ready
    .flatMap((x) => (has(x.first) ? [{ x, rank: 2 }] : has(x.all) ? [{ x, rank: 1 }] : []))
    .sort((a, b) => b.rank - a.rank || person(b.x.p) - person(a.x.p) || a.x.p.name.localeCompare(b.x.p.name))
    .slice(0, most)
    .map(({ x: { p } }) => ({ p, said: words.every((w) => startsWord(sameLetters(p.summary ?? ''), w)) ? undefined : passage(p, words) }))
}

/** The words around the first of `words` a page has, longest word first, without its marks. */
function passage(p: Said, words: string[]) {
  const text = [...(p.fields ?? []).map((f) => `${f.key}: ${f.value}`), p.body, p.gmNotes]
    .filter(Boolean)
    .join('\n')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/^:::.*$/gm, '')
    .replace(/[*_#>`]+/g, '')
  for (const w of [...words].sort((a, b) => b.length - a.length)) {
    const at = text.search(new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'iu'))
    if (at < 0) continue
    const line = text.slice(text.lastIndexOf('\n', at) + 1, (text.indexOf('\n', at) + 1 || text.length + 1) - 1)
    const from = at - text.lastIndexOf('\n', at) - 1
    const start = from > 60 ? line.indexOf(' ', from - 50) + 1 : 0
    const cut = line.slice(start, start + 140)
    return `${start ? '…' : ''}${cut.trim()}${start + 140 < line.length ? '…' : ''}`
  }
  return undefined
}
