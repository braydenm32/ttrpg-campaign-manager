/**
 * “Something happened…” (src/happened/): the pure sums. What can happen to a kind of page, the
 * lines in the world that still say otherwise (worked out again from the pages as they are, never
 * kept), the new wording offered for each, and the GM-only passage put beside a line players read.
 * No screen code and no database here, so tests read them directly.
 */
import type { Detail, Entity, HappenedNote, Pin, Session } from '../db'
import { nameIndex } from '../links'
import { CLOSER, readOpener, splitSecrets } from '../secretText'
import { isPlace, withBelow } from '../nesting'

export type HappenedKind = HappenedNote['kind']

const PEOPLE = new Set(['npc', 'pc'])
/** Page kinds that are no thing, person or place: nothing “happens” to a quest, an event or a table. */
const NEVER = new Set(['event', 'quest', 'lore', 'table'])

/** What can happen to a page of this kind, in the box's order. None: the More menu offers nothing. */
export function kindsFor(e: Pick<Entity, 'type'>): HappenedKind[] {
  if (NEVER.has(e.type)) return []
  if (PEOPLE.has(e.type)) return ['died', 'captured', 'renamed', 'moved']
  if (e.type === 'item') return ['destroyed', 'hands', 'renamed', 'moved']
  if (e.type === 'location' || e.type === 'shop') return ['destroyed', 'hands', 'renamed', 'moved']
  if (e.type === 'faction') return ['destroyed', 'renamed', 'moved']
  if (e.type === 'deity') return ['renamed']
  return ['destroyed', 'renamed', 'moved']
}

export const KIND_LABEL: Record<HappenedKind, string> = {
  died: 'Died',
  captured: 'Captured',
  destroyed: 'Destroyed',
  hands: 'Changed hands',
  renamed: 'Renamed',
  moved: 'Moved',
}

/** What the change needs besides the date and place: a holder, a new name, or a place. */
export const needOf = (k: HappenedKind): 'holder' | 'name' | 'place' | undefined =>
  k === 'hands' ? 'holder' : k === 'renamed' ? 'name' : k === 'moved' ? 'place' : undefined

/** The status a person's page takes (Entity.status), where the app has one. */
export const statusOf = (k: HappenedKind) => (k === 'died' ? ('dead' as const) : k === 'captured' ? ('captured' as const) : undefined)

/** The timeline event's name. */
export function eventName(kind: HappenedKind, name: string, toName?: string) {
  switch (kind) {
    case 'died':
      return `${name} dies`
    case 'captured':
      return `${name} is captured`
    case 'destroyed':
      return `${name} is destroyed`
    case 'hands':
      return `${name} passes to ${toName || 'a new holder'}`
    case 'renamed':
      return `${name} becomes ${toName || 'something new'}`
    case 'moved':
      return `${name} moves to ${toName || 'a new place'}`
  }
}

/** The words a proposed line adds after the name: “died 14 Ashfall 3011 AW”. */
export function tagFor(kind: HappenedKind, date: string, toName?: string) {
  const on = date ? ` ${date}` : ''
  switch (kind) {
    case 'died':
      return `died${on}`
    case 'captured':
      return `captured${on}${toName ? `, held at ${toName}` : ''}`
    case 'destroyed':
      return `destroyed${on}`
    case 'hands':
      return `with ${toName || 'someone else'}${date ? ` since ${date}` : ' now'}`
    case 'moved':
      return `moved to ${toName || 'elsewhere'}${date ? `, ${date}` : ''}`
    case 'renamed':
      return `now ${toName}`
  }
}

/** How the Desk says the lines still read: “as alive”. */
export const stillAs = (k: HappenedKind) =>
  ({ died: 'as alive', captured: 'as free', destroyed: 'as whole', hands: 'as with their old holder', renamed: 'by the old name', moved: 'as where it was' })[k]

/* ———————————————————————— Finding the lines ———————————————————————— */

/** Who reads a spot: only the GM, some players (a “:::for” passage), or every player who reads the page. */
export type Readers = 'gm' | 'some' | 'players'

/** A short fingerprint of a line's words (never the words themselves, which can hold secrets). */
export function lineHash(text: string) {
  let h = 0x811c9dc5
  for (const ch of text.replace(/\s+/g, ' ').trim()) {
    h ^= ch.codePointAt(0)!
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36)
}

export type LinePart = 'summary' | 'body' | 'gmNotes' | `field:${number}`

/** One line in the world that names the page. */
export interface Found {
  /** `<page id>:<part>:<hash>`: what “Leave it” and “Use this” remember. */
  key: string
  rowId: string
  part: LinePart
  /** The line (or, in a long paragraph, the sentence) as it is now. */
  piece: string
  /** The whole line the piece sits in (a detail's value, the summary, a line of the text). */
  line: string
  readers: Readers
  /** Named only by another name (“the Reeve”, a first name), which may mean someone else. */
  byOther?: string
  /** An event on the timeline: what happened then stays as it was. */
  history?: boolean
  /** A detail's name, for the words “Detail · Ruler”. */
  detail?: string
  /** In the text, the line right after it opens a GM-only passage of one line (where a new wording may wait). */
  aside?: string
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const wholeWord = (name: string) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(name)}(?![\\p{L}\\p{N}])`, 'iu')

const TITLES = new Set(['sir', 'dame', 'lord', 'lady', 'king', 'queen', 'prince', 'princess', 'duke', 'duchess', 'count', 'countess', 'baron', 'baroness', 'father', 'mother', 'brother', 'sister', 'captain', 'reeve', 'master', 'mistress', 'old', 'young', 'the', 'saint', 'st', 'doctor', 'dr', 'professor', 'magister', 'archmage', 'high', 'lady.', 'mr', 'mrs', 'ms'])

/** A person's first name past titles, when no other page answers to it (per list of pages: a WeakMap). */
const firstNames = new WeakMap<Entity[], { length: number; first: Map<string, string | null> }>()
function firstNameOf(e: Entity, pages: Entity[]) {
  if (!PEOPLE.has(e.type)) return undefined
  let kept = firstNames.get(pages)
  if (!kept || kept.length !== pages.length) {
    const first = new Map<string, string | null>()
    for (const p of pages) {
      if (!PEOPLE.has(p.type)) continue
      const w = p.name.trim().split(/\s+/).find((x) => !TITLES.has(x.toLowerCase()))
      if (!w || w.length < 4 || w.toLowerCase() === p.name.trim().toLowerCase()) continue
      const k = w.toLowerCase()
      first.set(k, first.has(k) && first.get(k) !== p.id ? null : p.id)
    }
    for (const p of pages) for (const n of [p.name, ...(p.aliases ?? [])]) if (first.has(n.trim().toLowerCase()) && first.get(n.trim().toLowerCase()) !== p.id) first.delete(n.trim().toLowerCase())
    kept = { length: pages.length, first }
    firstNames.set(pages, kept)
  }
  const w = e.name.trim().split(/\s+/).find((x) => !TITLES.has(x.toLowerCase()))
  return w && kept.first.get(w.toLowerCase()) === e.id ? w : undefined
}

/** What a line is looked for by: the page's name (or its old name), and the other names it goes by. */
export interface Needles {
  name: string
  /** Other names (folded away, never proposed by default): nicknames of four letters or more, a one-word one only written as a name (`otherNameAt`). */
  others: string[]
  /** A person's first name when no other page answers to it, counted only written with a capital. */
  first?: string
}

export function needlesOf(subject: Entity, pages: Entity[], kind: HappenedKind, oldName?: string): Needles {
  if (kind === 'renamed') return { name: oldName ?? subject.name, others: [] }
  const others = (subject.aliases ?? []).map((a) => a.trim()).filter((a) => a.length >= 4 && a.toLowerCase() !== subject.name.trim().toLowerCase())
  const first = firstNameOf(subject, pages)
  return { name: subject.name, others, ...(first ? { first } : {}) }
}

/** The page a [[link]] in this text points at, by the world's own name index. */
function linksTo(text: string, subjectId: string, index: Map<string, Entity>) {
  for (const m of text.matchAll(/\[\[([^\]|]+)/g)) if (index.get(m[1].trim().toLowerCase())?.id === subjectId) return true
  return false
}

/** What may stand between a sentence's start and its first word: opening quotes and brackets, and Markdown's own marks. */
const OPENING = /[\s*_~=`"“‘'([{>#|]+$/u
/** After one of these (or at the very start) a new sentence begins: its first word has a capital whatever it is. */
const NEW_SENTENCE = /[.!?…:]["”’')\]*_]*$/u
/** Not a sentence's end, though it has a full stop. */
const SHORTENED = /(?<!\p{L})(?:mr|mrs|ms|dr|st|prof|capt|lt|sgt)\.$/iu

/**
 * Where another name stands in a piece, as a name. Two words or more (“the Reeve”) are found as they
 * are, in any capitals. One word alone may be an everyday word (“Still”), so it counts only written
 * with its capital inside a sentence, never as the sentence's first word, in a heading or in a link
 * to another page, where a capital says nothing; or standing alone, as the whole of a detail, a
 * table's cell or a quotation (known as “Still”). In letters that have no capitals it counts as it is.
 */
export function otherNameAt(piece: string, name: string): { at: number; end: number } | undefined {
  const word = name.trim()
  if (/\s/.test(word) || word.charAt(0).toLowerCase() === word.charAt(0).toUpperCase()) {
    const m = wholeWord(word).exec(piece)
    return m ? { at: m.index, end: m.index + m[0].length } : undefined
  }
  const heading = /^\s*#/.test(piece)
  for (const m of piece.matchAll(new RegExp(wholeWord(word).source, 'giu'))) {
    if (m[0].charAt(0) !== m[0].charAt(0).toUpperCase()) continue
    const found = { at: m.index, end: m.index + m[0].length }
    const before = piece.slice(0, found.at).replace(/^\s*(?:#+|[-*+]|\d+[.)])\s+/, '')
    const after = piece.slice(found.end)
    if (before.lastIndexOf('[[') > before.lastIndexOf(']]')) continue
    if (/(?:^|[|;])[\s*_]*$/.test(before) && /^[\s*_]*(?:[|;]|$)/.test(after)) return found
    if (/[“"‘][*_]*$/.test(before) && /^[*_]*[,.]?[*_]*[”"’]/.test(after)) return found
    const opened = before.match(OPENING)?.[0] ?? ''
    const rest = before.slice(0, before.length - opened.length)
    // A quotation opened in the middle of a sentence begins one of its own (He said, “Still here.”), and so does a table's cell.
    if (heading || !rest || /["“‘|]/.test(opened) || (NEW_SENTENCE.test(rest) && !SHORTENED.test(rest))) continue
    return found
  }
  return undefined
}

/** How a piece names the page: by name (or a link), by another name, or not at all. */
function namedBy(piece: string, n: Needles, linked: boolean): { by: 'name' } | { by: 'other'; word: string } | undefined {
  if (linked || wholeWord(n.name).test(piece)) return { by: 'name' }
  for (const o of n.others) if (otherNameAt(piece, o)) return { by: 'other', word: o }
  // A first name counts only written with a capital (“Odile”, never “odile”).
  if (n.first) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(n.first)}(?![\\p{L}\\p{N}])`, 'gu')
    for (const m of piece.matchAll(re)) if (/\p{Lu}/u.test(m[0][0])) return { by: 'other', word: n.first }
  }
  return undefined
}

/** The pieces of one line: itself, or past 220 letters its sentences. */
const piecesOf = (line: string) => (line.length > 220 ? (line.match(/[^.!?]+[.!?]+["”’)]*\s*|[^.!?]+$/g) ?? [line]) : [line]).map((p) => p.trim()).filter(Boolean)

/** A text's lines with who reads each, read as `splitSecrets` reads passages (markers and one-line passages left out). */
export function textLines(text: string, open: boolean) {
  const out: { line: string; at: number; readers: Readers }[] = []
  const lines = (text ?? '').split(/\r\n?|\n/)
  let outer: 'gm' | 'for' | 'foryou' | undefined
  let depth = 0
  lines.forEach((line, at) => {
    const opener = readOpener(line)
    if (outer) {
      if (CLOSER.test(line)) depth--
      else if (opener && opener.one === undefined) depth++
      if (depth === 0) outer = undefined
      else if (!opener && !CLOSER.test(line)) out.push({ line, at, readers: !open || outer === 'gm' ? 'gm' : outer === 'for' ? 'some' : 'players' })
      return
    }
    if (opener) {
      if (opener.one === undefined) {
        outer = opener.kind
        depth = 1
      }
      return
    }
    if (CLOSER.test(line)) return
    out.push({ line, at, readers: open ? 'players' : 'gm' })
  })
  return out
}

/** A page some player reads (shown to all, or to some by name). */
export const pageOpen = (e: Pick<Entity, 'visibility' | 'revealedTo'>) => e.visibility !== 'gm' || !!e.revealedTo?.length

/** The one-line GM-only passage right after line `at`, if there is one: its words. */
function asideAfter(lines: string[], at: number) {
  const o = lines[at + 1] !== undefined ? readOpener(lines[at + 1]) : null
  if (!o || o.kind !== 'gm' || o.one !== undefined || (o.first ?? '').trim()) return undefined
  const words = lines[at + 2]
  if (words === undefined || readOpener(words) || CLOSER.test(words) || !CLOSER.test(lines[at + 3] ?? '')) return undefined
  return words
}

const found = new WeakMap<Entity[], Map<string, Found[]>>()

/**
 * Every line on the world's pages that names `subject` (its own page and templates aside), worked out
 * once per list of pages and needles (a WeakMap on the list, as `findBacklinks` keeps its answer), so
 * the list given back is shared: never change it.
 */
export function linesNaming(subject: Entity, pages: Entity[], n: Needles): Found[] {
  let byKey = found.get(pages)
  if (!byKey) found.set(pages, (byKey = new Map()))
  const key = `${subject.id}\u0000${n.name}\u0000${n.others.join('\u0001')}\u0000${n.first ?? ''}`
  const kept = byKey.get(key)
  if (kept) return kept
  const index = nameIndex(pages)
  const words = [n.name, ...n.others, n.first ?? '', subject.name, ...(subject.aliases ?? [])].map((w) => w.trim().toLowerCase()).filter(Boolean)
  const out: Found[] = []
  for (const e of pages) {
    if (e.id === subject.id || e.template) continue
    const all = `${e.summary}\n${e.body}\n${e.gmNotes}\n${e.fields.map((f) => f.value).join('\n')}`.toLowerCase()
    if (!words.some((w) => all.includes(w)) && !e.fields.some((f) => f.to === subject.id)) continue
    const open = pageOpen(e)
    const history = e.type === 'event'
    const add = (part: LinePart, piece: string, line: string, readers: Readers, linked: boolean, more: Partial<Found> = {}) => {
      const by = namedBy(piece, n, linked || linksTo(piece, subject.id, index))
      if (!by) return
      out.push({ key: `${e.id}:${part}:${lineHash(piece)}`, rowId: e.id, part, piece, line, readers, ...(by.by === 'other' ? { byOther: by.word } : {}), ...(history ? { history } : {}), ...more })
    }
    for (const p of piecesOf(e.summary ?? '')) add('summary', p, e.summary, open ? 'players' : 'gm', false)
    e.fields.forEach((f: Detail, i) => {
      if (!f.value.trim()) return
      add(`field:${i}`, f.value, f.value, open && !f.gm ? 'players' : 'gm', f.to === subject.id, { detail: f.key })
    })
    for (const [part, text] of [['body', e.body], ['gmNotes', e.gmNotes]] as const) {
      const lines = (text ?? '').split(/\r\n?|\n/)
      for (const l of textLines(text ?? '', part === 'body' && open)) {
        const aside = part === 'body' && l.readers !== 'gm' ? asideAfter(lines, l.at) : undefined
        for (const p of piecesOf(l.line)) add(part, p, l.line, part === 'gmNotes' ? 'gm' : l.readers, false, aside !== undefined ? { aside } : {})
      }
    }
  }
  byKey.set(key, out)
  return out
}

/** Pins whose label names the page (any kind but a token), or that open it when it moved or is gone. */
export function pinsNaming(subject: Entity, pins: Pin[], n: Needles, kind: HappenedKind) {
  return pins.filter((p) => !p.token && (wholeWord(n.name).test(p.label ?? '') || (p.entityId === subject.id && (kind === 'moved' || kind === 'destroyed' || kind === 'died'))))
}

/** Sessions that name the page: the ones still to play (their plan and planned scenes) listed, the played ones only counted. */
export function sessionsNaming(subject: Entity, sessions: Session[], n: Needles) {
  const re = wholeWord(n.name)
  const link = (t: string | undefined) => !!t && (re.test(t) || new RegExp(`\\[\\[\\s*${escapeRe(subject.name)}\\s*[\\]|]`, 'i').test(t))
  const planned: Session[] = []
  let played = 0
  for (const s of sessions) {
    const done = !!s.playedAt || !!s.startedAt
    const scenes = s.prep?.scenes ?? []
    const names = link(s.notes) || link(s.prep?.strongStart) || scenes.some((x) => link(x.text) || link(x.readAloud) || x.presentIds?.includes(subject.id))
    if (done) {
      if (names || link(s.happened) || link(s.recap)) played++
    } else if (names) planned.push(s)
  }
  return { planned, played }
}

/* ———————————————————————— The new wording ———————————————————————— */

/** A detail that says who holds or runs something reads better as “none since … died”. */
const OFFICE = /^(ruler|rulers|ruled by|keeper|owner|owned by|leader|led by|head|lord|lady|master|mistress|held by|carried by|governor|chief|captain|commander|steward|reeve|mayor|warden|priest|high priest|abbot|abbess|boss|patron|employer|run by)$/i

export interface Wording {
  kind: HappenedKind
  /** The date in the world's words (“14 Ashfall 3011 AW”), or '' when none was given. */
  date: string
  /** The new holder or place's name, or the new name. */
  toName?: string
  needles: Needles
}

/** Where the name sits in a piece: the whole [[link]] if it is in one, and a possessive after it. */
function nameSpot(piece: string, w: Wording, subjectIds: { index: Map<string, Entity>; id: string } | undefined) {
  // A [[link]] to the page first: “[[Odile Fairweather|the Reeve]]”.
  if (subjectIds)
    for (const m of piece.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g))
      if (subjectIds.index.get(m[1].trim().toLowerCase())?.id === subjectIds.id) return { at: m.index!, end: m.index! + m[0].length }
  for (const n of [w.needles.name, ...w.needles.others, ...(w.needles.first ? [w.needles.first] : [])]) {
    const m = w.needles.others.includes(n) ? undefined : wholeWord(n).exec(piece)
    const spot = m ? { at: m.index, end: m.index + m[0].length } : w.needles.others.includes(n) ? otherNameAt(piece, n) : undefined
    if (!spot) continue
    // Inside a [[link]] that names it some other way: after the link.
    const open = piece.lastIndexOf('[[', spot.at)
    const close = piece.indexOf(']]', spot.at)
    if (open >= 0 && close >= 0 && piece.lastIndexOf(']]', spot.at) < open) spot.end = close + 2
    return spot
  }
  return undefined
}

/**
 * The new wording for one piece, changing only the clause that is now untrue: the name gets what
 * happened after it in brackets, a detail naming who holds an office says “none since … died”, a
 * new name takes the old one's place. Undefined where no safe wording can be made (a heading, a
 * table row, a piece already saying so, a marker line), so only Edit it and Leave it are offered.
 */
export function proposeFor(f: Pick<Found, 'piece' | 'detail' | 'part'>, w: Wording, link?: { index: Map<string, Entity>; id: string }): string | undefined {
  const piece = f.piece
  if (/^\s*(#|\||:::|!\[)/.test(piece) || /^[ \t]*:::/m.test(piece) || /[\r\n]/.test(piece)) return undefined
  if (w.kind === 'renamed') {
    if (!w.toName?.trim()) return undefined
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(w.needles.name)}(?![\\p{L}\\p{N}])`, 'giu')
    const next = piece.replace(re, () => w.toName!.trim())
    return next === piece ? undefined : next
  }
  const tag = tagFor(w.kind, w.date, w.toName)
  if (piece.includes(tag)) return undefined
  if (w.kind === 'died' && f.detail && OFFICE.test(f.detail.trim())) {
    const parts = piece.split(/(;\s*)/)
    let done = false
    const next = parts.map((p, i) => (i % 2 || done || !nameSpot(p, w, link) ? p : ((done = true), `none since ${p.trim()} died${w.date ? ` (${w.date})` : ''}`))).join('')
    return done ? next : undefined
  }
  const spot = nameSpot(piece, w, link)
  if (!spot) return undefined
  let end = spot.end
  const poss = piece.slice(end).match(/^['’]s\b/)
  if (poss) end += poss[0].length
  return `${piece.slice(0, end)} (${tag})${piece.slice(end)}`
}

/** Whether a piece already says what happened (the tag, or the date beside a word for it). */
export function saysItAlready(piece: string, w: Wording) {
  if (w.kind === 'renamed') return !!w.toName && wholeWord(w.toName).test(piece) && !wholeWord(w.needles.name).test(piece.replace(wholeWord(w.toName), ''))
  if (piece.includes(tagFor(w.kind, w.date, w.toName))) return true
  return !!w.date && piece.includes(w.date)
}

/* ———————————————————————— Words players read: the GM-only passage beside ———————————————————————— */

/** What players get of a text, read as the app and the server read it. */
export const theirsOf = (text: string) =>
  splitSecrets(text)
    .filter((seg) => seg.kind === 'text' || seg.kind === 'foryou')
    .map((seg) => seg.body)
    .join('\n')

/**
 * The text with a GM-only passage holding `newLine` put right after the line `line` (the owner's
 * 18b: a line players read is never changed before they are told). Refused (undefined) when the
 * line isn't there exactly once as a whole line outside every passage, when the new words would
 * open or close a passage, or when players' copy of the text would differ in any way.
 */
export function withAside(text: string, line: string, newLine: string): string | undefined {
  if (/[\r\n]/.test(newLine) || /^[ \t]*:::/.test(newLine) || readOpener(newLine) || CLOSER.test(newLine) || !newLine.trim()) return undefined
  const lines = text.split(/\r\n?|\n/)
  const at = textLines(text, true).filter((l) => l.line === line && l.readers === 'players')
  if (at.length !== 1 || lines.filter((l) => l === line).length !== 1) return undefined
  if (asideAfter(lines, at[0].at) !== undefined) return undefined
  const i = at[0].at
  const next = [...lines.slice(0, i + 1), ':::gm', newLine, ':::', ...lines.slice(i + 1)].join('\n')
  // Line endings come back as \n, so compare players' copies with the same endings.
  if (theirsOf(next) !== theirsOf(lines.join('\n'))) return undefined
  return next
}

/**
 * The text with the words of a passage made by `withAside` (`oldWords`, right after `line`) changed
 * to `newLine`: a newer happening's wording taking an earlier one's place. Refused as `withAside`
 * refuses, and whenever players' copy of the text would differ at all.
 */
export function replaceAside(text: string, line: string, oldWords: string, newLine: string): string | undefined {
  if (/[\r\n]/.test(newLine) || /^[ \t]*:::/.test(newLine) || readOpener(newLine) || CLOSER.test(newLine) || !newLine.trim()) return undefined
  const lines = text.split(/\r\n?|\n/)
  const hits = lines.flatMap((l, i) => (l === line && asideAfter(lines, i) === oldWords ? [i] : []))
  if (hits.length !== 1) return undefined
  const next = lines.slice()
  next[hits[0] + 2] = newLine
  const out = next.join('\n')
  return theirsOf(out) === theirsOf(lines.join('\n')) ? out : undefined
}

/**
 * The text with a passage made by `withAside` swapped in for the line before it (“Tell players
 * now”): the old line and the passage go, the passage's words stand in the old line's place. Only
 * when the passage is still exactly one line of words between its markers right after that line, and
 * players' copy then differs from before only by that line.
 */
export function swapAsideIn(text: string, line: string, newLine: string): string | undefined {
  const lines = text.split(/\r\n?|\n/)
  const hits = lines.flatMap((l, i) => (l === line && asideAfter(lines, i) === newLine ? [i] : []))
  if (hits.length !== 1) return undefined
  const i = hits[0]
  const next = [...lines.slice(0, i), newLine, ...lines.slice(i + 4)].join('\n')
  const before = theirsOf(lines.join('\n'))
  const after = theirsOf(next)
  const at = before.split('\n').indexOf(line)
  if (at < 0) return undefined
  const expected = before.split('\n')
  expected[at] = newLine
  return after === expected.join('\n') ? next : undefined
}

/**
 * Places a page may be filed under (any place but itself; `moving`: and none of the pages inside it,
 * as every other place picker leaves them out, or the two would be inside each other), and who may hold a thing.
 */
export const placesFor = (subject: Entity, pages: Entity[], moving = false) => {
  const below = moving ? withBelow(subject.id, pages) : undefined
  return pages.filter((e) => isPlace(e) && e.id !== subject.id && !e.template && !below?.has(e.id))
}
export const holdersFor = (subject: Entity, pages: Entity[]) => pages.filter((e) => ['npc', 'pc', 'faction', 'location', 'shop'].includes(e.type) && e.id !== subject.id && !e.template)

/** The new wordings waiting beside lines players read (made by `withAside`, known by their fingerprints), page by page. */
export function waitingAsides(pages: Entity[], asides: Record<string, string[]> | undefined) {
  const out: { page: Entity; line: string; newLine: string }[] = []
  if (!asides) return out
  const byId = new Map(pages.map((e) => [e.id, e]))
  for (const [rowId, hashes] of Object.entries(asides)) {
    const e = byId.get(rowId)
    if (!e || !hashes?.length) continue
    const lines = (e.body ?? '').split(/\r\n?|\n/)
    lines.forEach((line, i) => {
      const words = asideAfter(lines, i)
      if (words !== undefined && hashes.includes(lineHash(words)) && !readOpener(line) && !CLOSER.test(line)) out.push({ page: e, line, newLine: words })
    })
  }
  return out
}

/** The GM's notes under a backup's new ids (a restore makes new ids for every page): what `id` gives for each old one. */
export function moveHappened(notes: Record<string, HappenedNote> | undefined, id: (old: string) => string): Record<string, HappenedNote> | undefined {
  if (!notes || typeof notes !== 'object' || Array.isArray(notes)) return undefined
  const keys = (r: Record<string, string[]> | undefined) => (r && typeof r === 'object' ? Object.fromEntries(Object.entries(r).map(([k, v]) => [id(k), v])) : undefined)
  const out: Record<string, HappenedNote> = {}
  for (const [k, n] of Object.entries(notes)) {
    if (!n || typeof n !== 'object') continue
    out[id(k)] = {
      ...n,
      event: typeof n.event === 'string' ? id(n.event) : undefined,
      to: typeof n.to === 'string' ? (n.to === 'party' ? 'party' : id(n.to)) : undefined,
      dealt: keys(n.dealt),
      asides: keys(n.asides),
      closed: Array.isArray(n.closed) ? n.closed.map(id) : undefined,
      events: Array.isArray(n.events) ? n.events.map(id) : undefined,
      pending:
        n.pending && typeof n.pending === 'object'
          ? { ...n.pending, heldBy: typeof n.pending.heldBy === 'string' ? (n.pending.heldBy === 'party' ? 'party' : id(n.pending.heldBy)) : undefined, parentId: typeof n.pending.parentId === 'string' ? id(n.pending.parentId) : undefined }
          : undefined,
    }
  }
  return Object.keys(out).length ? out : undefined
}
