/**
 * Reading a quick note for something that happened (“Odile died in the night”): which page it names
 * and what it says happened, or nothing. Pure, so the Lectern's chip and any other quick note can
 * share it: `readHappening(text, pages)`. The names are looked up in an index made once per list of
 * pages (a WeakMap on the list, as `nameIndex` keeps its answer), so a key press costs only the note.
 */
import type { Entity } from '../db'
import { kindsFor, otherNameAt, type HappenedKind } from './sums'

/** Words that say what happened, first match wins (so “killed and burned” reads as died). */
const VERBS: [RegExp, HappenedKind][] = [
  [/\b(died|dies|dead|killed|slain|murdered|executed|perished|passed away|is no more)\b/i, 'died'],
  [/\b(captured|arrested|kidnapped|taken prisoner|imprisoned|caught|seized by)\b/i, 'captured'],
  [/\b(destroyed|burned down|burnt down|razed|collapsed|sank|smashed|shattered|torn down|fell to ruin)\b/i, 'destroyed'],
  [/\b(gave|given|sold|stole|stolen|handed over|handed|bought|traded|won)\b/i, 'hands'],
  [/\b(renamed|now called|now known as)\b/i, 'renamed'],
  [/\b(moved to|moves to|fled to|left for|went to|settled in)\b/i, 'moved'],
]

const TITLES = new Set(['sir', 'dame', 'lord', 'lady', 'king', 'queen', 'prince', 'princess', 'duke', 'duchess', 'count', 'countess', 'baron', 'baroness', 'father', 'mother', 'brother', 'sister', 'captain', 'reeve', 'master', 'mistress', 'old', 'young', 'the', 'saint', 'doctor', 'professor'])

interface Index {
  length: number
  /** Whole names and other names, lower case, longest first. `word`: a one-word other name, which may be an everyday word, so it counts only written as a name (`otherNameAt`). */
  names: { n: string; e: Entity; word?: string }[]
  /** A person's first name past titles, or their last, when only one page answers to it (with a capital in the note). */
  first: Map<string, Entity>
}
const indexes = new WeakMap<Entity[], Index>()

function indexOf(pages: Entity[]): Index {
  const kept = indexes.get(pages)
  if (kept && kept.length === pages.length) return kept
  const names: Index['names'] = []
  const first = new Map<string, Entity | null>()
  for (const e of pages) {
    if (e.template || !kindsFor(e).length) continue
    const itself = e.name.trim().toLowerCase()
    for (const n of [e.name, ...(e.aliases ?? [])].map((x) => x.trim())) if (n.length >= 4) names.push({ n: n.toLowerCase(), e, ...(n.toLowerCase() !== itself && !/\s/.test(n) ? { word: n } : {}) })
    if (e.type === 'npc' || e.type === 'pc') {
      const w = e.name.trim().split(/\s+/).find((x) => !TITLES.has(x.toLowerCase()))
      const whole = e.name.trim().toLowerCase()
      // A last name only from a plain name ("Ilse Marrow"), never a description ("the Captain of the Seven").
      const own = e.name.trim().split(/\s+/).filter((x) => !TITLES.has(x.toLowerCase()))
      const last = own.length > 1 && own.every((x) => /^\p{Lu}/u.test(x)) ? own[own.length - 1] : undefined
      for (const x of new Set([w, last].flatMap((n) => (n && n.length >= 4 && n.toLowerCase() !== whole ? [n.toLowerCase()] : [])))) first.set(x, first.has(x) && first.get(x) !== e ? null : e)
    }
  }
  for (const { n } of names) if (first.has(n)) first.set(n, null)
  names.sort((a, b) => b.n.length - a.n.length)
  const out: Index = { length: pages.length, names, first: new Map([...first].filter((x): x is [string, Entity] => !!x[1])) }
  indexes.set(pages, out)
  return out
}

/** A one-word other name that opens the note counts when what it did comes right after it (“Rook was killed”, never “Still, the guard died”). */
const DID = /^\s+(?:was|is|has|got|gets|died|dies|fled|moved|moves|went|settled|burned|burnt|sank|collapsed|fell)\b/i
const opens = (said: string, word: string) => said.startsWith(word) && DID.test(said.slice(word.length))

const letter = /[\p{L}\p{N}]/u
const wordAt = (lower: string, at: number, len: number) => !letter.test(lower[at - 1] ?? '') && !letter.test(lower[at + len] ?? '')

export interface Happening {
  page: Entity
  kind: HappenedKind
}

/**
 * The page a note names and what it says happened to it, if it says one of the things the box can
 * record and the page is one that thing can happen to. A whole name or other name wins over a first
 * or last name; with no word for what happened, nothing.
 */
export function readHappening(text: string, pages: Entity[]): Happening | undefined {
  const t = text.trim()
  if (t.length < 6) return undefined
  const verb = VERBS.find(([re]) => re.test(t))
  if (!verb) return undefined
  // Who moved comes before the word; what comes after it is where they went.
  const said = verb[1] === 'moved' ? t.slice(0, t.search(verb[0])) : t
  const lower = said.toLowerCase()
  const ix = indexOf(pages)
  let page: Entity | undefined
  for (const { n, e, word } of ix.names) {
    const at = lower.indexOf(n)
    if (at >= 0 && (word ? otherNameAt(said, word) || opens(said, word) : wordAt(lower, at, n.length))) {
      page = e
      break
    }
  }
  if (!page)
    for (const m of said.matchAll(/\p{Lu}[\p{L}'’-]+/gu)) {
      const e = ix.first.get(m[0].replace(/['’]s$/, '').toLowerCase())
      if (e) {
        page = e
        break
      }
    }
  if (!page) return undefined
  const kinds = kindsFor(page)
  return kinds.includes(verb[1]) ? { page, kind: verb[1] } : undefined
}
