import { LIFE_STATUS, type Entity, type LifeStatus, type Session } from '../db'
import { withValue } from '../details'
import { splitSecrets } from '../secretText'
import { pageByName } from './worldText'
import { salvage } from './salvage'

/**
 * "Fix with Claude" on the Archivist's contradiction check: Claude reads the contradictions still
 * listed, with the context the GM typed under each, and proposes small changes to named parts of
 * named pages and sessions (a passage swapped for new wording, a detail, alive or dead). Nothing is
 * saved until the GM uses a change, and each one is worked out again against the page as it is
 * then, so a page edited meanwhile is never overwritten. These are the sums; the screen is in
 * Archivist.tsx.
 */

/** Which part of a page or session a change is to. */
export type FixPart = 'summary' | 'text' | 'notes' | 'detail' | 'status' | 'recap' | 'sessionNotes'

export interface Amendment {
  id: string
  /** The contradiction it fixes (`Issue.id`). */
  issue: string
  /** A page, by the name Claude gave… */
  page?: string
  /** …or a session, by its number. */
  session?: number
  part: FixPart
  /** The detail's name, for `part: 'detail'`. */
  detail?: string
  /** The exact wording it replaces. Empty: the new wording is added at the end. */
  find: string
  replace: string
  /** One line on why. */
  why: string
  /** What the GM did with it. */
  state?: 'used' | 'skipped'
}

/** Claude's answer: the changes, and a word on any contradiction it changes nothing for. */
export interface FixRound {
  at: number
  amendments: Amendment[]
  /** Issue id → Claude's note (why nothing needs changing, or a question back). */
  notes: Record<string, string>
  /** Claude's answer, as it came, when none of it could be read. */
  unread?: string
}

const PARTS: Record<string, FixPart> = {
  summary: 'summary',
  text: 'text',
  body: 'text',
  'main text': 'text',
  notes: 'notes',
  'gm notes': 'notes',
  'private notes': 'notes',
  detail: 'detail',
  details: 'detail',
  status: 'status',
  recap: 'recap',
  'session notes': 'sessionNotes',
}

/** The words for each part, on the change's card. */
export const PART_WORDS: Record<FixPart, string> = {
  summary: 'Summary',
  text: 'Main text',
  notes: 'Private notes',
  detail: 'Detail',
  status: 'Alive or dead',
  recap: 'Recap',
  sessionNotes: 'Session notes',
}

export function fixInstructions() {
  return `Answer with a single JSON code block (\`\`\`json … \`\`\`) holding an array. For each change the notes need, one object:
{"issue":1,"page":"exact page name","part":"summary|text|notes|detail|status","detail":"detail name (only for part detail)","find":"…","replace":"…","why":"one short line"}
or, for a session: {"issue":1,"session":19,"part":"recap|session notes","find":"…","replace":"…","why":"…"}

- "issue" is the number of the contradiction it fixes.
- "part": "summary" is the page's one-line summary, "text" its main text, "notes" its GM notes (secret), "detail" one of its details (the "- Name: value" lines), "status" whether a character is alive, dead, missing or captured (replace is one of those four words). For a session, "recap" is what the players read and "session notes" the GM's notes.
- "find" is the exact wording being replaced, copied character for character from the page as written above: a sentence or a few, never more than needed, and it must appear only once in that part. Leave "find" empty ("") to add "replace" as a new paragraph at the end of the part. For a detail, "find" may be empty and "replace" is then the detail's whole new value (a detail that isn't there yet is added).
- Keep every change inside one passage: never include a line starting with ":::" in "find" or "replace", and never move words out of a ":::gm" passage. Say who knows what the way the notes already do.
- Change as little as you can: fix the contradiction, keep the GM's voice and everything else as it was. Use [[Page name]] links the way the notes do.
- Fix each contradiction on the pages first. Propose a change to a session's recap or notes only when the session itself got it wrong: the GM is asked about those separately, after the page changes.
- When the GM's context says a contradiction is deliberate, or nothing should change, or you can't tell which side is right, write {"issue":1,"note":"one or two sentences"} instead of a change.
Write nothing outside the code block.`
}

const str = (x: unknown) => (typeof x === 'string' ? x : '')

/** Reads Claude's answer. `issueIds[n - 1]` is contradiction number n. */
export function readFixes(text: string, issueIds: string[], at = Date.now()): FixRound {
  const block = text.match(/```(?:json)?\s*([\s\S]*?)(?:```|$)/)?.[1] ?? text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)
  let raw: unknown
  try {
    raw = JSON.parse(block)
  } catch {
    raw = salvage(block)
  }
  const round: FixRound = { at, amendments: [], notes: {} }
  const list = Array.isArray(raw) ? raw : []
  let n = 0
  for (const r of list as Record<string, unknown>[]) {
    if (!r || typeof r !== 'object') continue
    const num = typeof r.issue === 'number' ? r.issue : parseInt(str(r.issue), 10)
    const issue = issueIds[num - 1]
    if (!issue) continue
    const note = str(r.note).trim()
    const part = PARTS[str(r.part).trim().toLowerCase()]
    const session = typeof r.session === 'number' ? r.session : /^\d+$/.test(str(r.session).trim()) ? parseInt(str(r.session), 10) : undefined
    const page = str(r.page).replace(/^\[\[|\]\]$/g, '').trim() || undefined
    if (!part || (!page && session === undefined)) {
      if (note) round.notes[issue] = round.notes[issue] ? `${round.notes[issue]}\n\n${note}` : note
      continue
    }
    // A session's parts go with a session, a page's with a page.
    if ((session !== undefined) !== (part === 'recap' || part === 'sessionNotes')) continue
    const replace = str(r.replace)
    if (!replace.trim() && part !== 'text' && part !== 'notes') continue
    round.amendments.push({
      id: `f${at.toString(36)}-${n++}`,
      issue,
      page: session === undefined ? page : undefined,
      session,
      part,
      detail: part === 'detail' ? str(r.detail).trim() || undefined : undefined,
      find: str(r.find),
      replace,
      why: str(r.why).trim(),
    })
  }
  if (!list.length && text.trim()) round.unread = text.trim()
  return round
}

/** A page or session a change is to, as it is now. */
export type Target = { kind: 'page'; page: Entity } | { kind: 'session'; session: Session }

export function targetOf(a: Amendment, entities: Entity[], sessions: Session[]): Target | undefined {
  if (a.session !== undefined) {
    const s = sessions.find((x) => x.number === a.session)
    return s && { kind: 'session', session: s }
  }
  const e = a.page ? pageByName(a.page, entities) : undefined
  return e && { kind: 'page', page: e }
}

/** Who can read the part changed: nobody but the GM, some players (a ":::for" passage), or the players. */
export type Readers = 'gm' | 'some' | 'players'

/** What a change does to its page or session, worked out against it as it is. */
export type Change =
  | { ok: true; old: string; readers: Readers; next: Entity | Session }
  | { ok: false; why: string }

/** A page that some player can read (shown to all, or to some by name). */
const pageRead = (e: Entity) => e.visibility !== 'gm' || !!e.revealedTo?.length

/** The wording as a pattern: any run of spaces matches any other, and curly quotes match straight ones. */
function pattern(find: string) {
  let out = ''
  for (const ch of find.trim()) {
    if (/\s/.test(ch)) {
      if (!out.endsWith('\\s+')) out += '\\s+'
    } else if (/['‘’]/.test(ch)) out += '[\'‘’]'
    else if (/["“”]/.test(ch)) out += '["“”]'
    else if (/[-–—]/.test(ch)) out += '[-–—]'
    else out += ch.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
  }
  return new RegExp(out, 'g')
}

/** What players get of a text, read as the app and the server read it (as `stripSecrets` in Markdown.tsx). */
const theirsOf = (text: string) =>
  splitSecrets(text)
    .filter((seg) => seg.kind === 'text' || seg.kind === 'foryou')
    .map((seg) => seg.body)
    .join('\n')

const MARKER = /^[ \t]*:::/m
const TOKEN = '\u0000fix\u0000'

/**
 * The text with `find` swapped for `replace` (or `replace` added at the end), and who reads that
 * spot. With `secrets`, the text's ":::gm" and ":::for" passages count: a change may never touch a
 * passage's marker lines, and the players' copy of the new text must be exactly their copy of the
 * old one with only the new wording in it, or the change is refused (nothing private ever comes out).
 */
export function swapText(text: string, find: string, replace: string, readers: Readers, secrets: boolean): { ok: true; text: string; old: string; readers: Readers } | { ok: false; why: string } {
  if (MARKER.test(find) || MARKER.test(replace)) return { ok: false, why: 'It touches where a private passage starts or ends, so it can’t be used here. Change the page yourself.' }
  let tokened: string
  let old = ''
  if (!find.trim()) {
    tokened = `${text.trimEnd()}${text.trim() ? '\n\n' : ''}${TOKEN}`
  } else {
    const hits = [...text.matchAll(pattern(find))]
    if (!hits.length) return { ok: false, why: 'That wording isn’t there any more: the page has changed since Claude read it.' }
    if (hits.length > 1) return { ok: false, why: `That wording is there ${hits.length} times, so it isn’t clear which to change.` }
    const at = hits[0].index!
    old = hits[0][0]
    tokened = text.slice(0, at) + TOKEN + text.slice(at + old.length)
  }
  const next = tokened.replace(TOKEN, () => replace)
  if (!secrets || readers === 'gm') return { ok: true, text: next, old, readers }
  // Who reads the spot, read the way the app and the server read passages.
  const seg = splitSecrets(tokened).find((s) => s.body.includes(TOKEN))
  const spot: Readers = !seg ? 'gm' : seg.kind === 'text' ? 'players' : seg.kind === 'for' ? 'some' : 'gm'
  const theirs = theirsOf(tokened)
  const expected = theirs.includes(TOKEN) ? theirs.replace(TOKEN, () => replace) : theirs
  const kinds = (t: string) => splitSecrets(t).map((s) => s.kind).join()
  if (theirsOf(next) !== expected || kinds(next) !== kinds(tokened))
    return { ok: false, why: 'It would change what players can see beyond the new wording, so it can’t be used here. Change the page yourself.' }
  return { ok: true, text: next, old, readers: spot === 'players' ? readers : spot }
}

/** What the change does to `target` with the wording `replace` (the GM may have edited Claude's). */
export function changeOf(a: Amendment, target: Target, replace = a.replace, entities: Entity[] = []): Change {
  if (target.kind === 'session') {
    const s = target.session
    if (a.part === 'recap') {
      const r = swapText(s.recap, a.find, replace, s.visibility === 'gm' ? 'gm' : 'players', true)
      return r.ok ? { ok: true, old: r.old, readers: r.readers, next: { ...s, recap: r.text } } : r
    }
    // The GM's notes: "What happened" first, then the plan (or the one box of an older session).
    const boxes = (['happened', 'notes'] as const).filter((k) => typeof s[k] === 'string')
    for (const k of a.find.trim() ? boxes : boxes.slice(0, 1)) {
      const r = swapText(s[k] ?? '', a.find, replace, 'gm', false)
      if (r.ok) return { ok: true, old: r.old, readers: 'gm', next: { ...s, [k]: r.text } }
      if (!r.why.startsWith('That wording isn’t')) return r
    }
    return { ok: false, why: 'That wording isn’t in the session’s notes any more.' }
  }
  const e = target.page
  const seen = pageRead(e)
  switch (a.part) {
    case 'summary': {
      const r = swapText(e.summary, a.find, replace.replace(/\s*[\r\n]+\s*/g, ' '), seen ? 'players' : 'gm', true)
      return r.ok ? { ok: true, old: r.old, readers: r.readers, next: { ...e, summary: r.text.replace(/\s*[\r\n]+\s*/g, ' ').trim() } } : r
    }
    case 'text': {
      const r = swapText(e.body, a.find, replace, seen ? 'players' : 'gm', true)
      return r.ok ? { ok: true, old: r.old, readers: r.readers, next: { ...e, body: r.text } } : r
    }
    case 'notes': {
      const r = swapText(e.gmNotes, a.find, replace, 'gm', false)
      return r.ok ? { ok: true, old: r.old, readers: 'gm', next: { ...e, gmNotes: r.text } } : r
    }
    case 'detail': {
      const key = (a.detail ?? '').trim()
      if (!key) return { ok: false, why: 'It doesn’t say which detail.' }
      const value = replace.replace(/\s*[\r\n]+\s*/g, ' ').trim()
      const i = e.fields.findIndex((f) => f.key.trim().toLowerCase() === key.toLowerCase())
      if (i < 0) return { ok: true, old: '', readers: seen ? 'players' : 'gm', next: { ...e, fields: [...e.fields, { key, value }] } }
      const d = e.fields[i]
      let now = value
      if (a.find.trim()) {
        const r = swapText(d.value, a.find, value, 'gm', false)
        if (r.ok) now = r.text
      }
      // A link stays a link when the new words still name a page; anything else is plain words.
      const linked = d.to ? pageByName(now, entities) : undefined
      const fields = e.fields.slice()
      fields[i] = withValue(d, now, linked ? { to: linked.id } : now === d.value ? { to: d.to, when: d.when } : {})
      return { ok: true, old: d.value, readers: seen && !d.gm ? 'players' : 'gm', next: { ...e, fields } }
    }
    case 'status': {
      const status = replace.trim().toLowerCase()
      if (!Object.hasOwn(LIFE_STATUS, status)) return { ok: false, why: `“${replace.trim()}” isn’t alive, dead, missing or captured.` }
      return { ok: true, old: e.status ?? 'alive', readers: seen && e.statusKnown ? 'players' : 'gm', next: { ...e, status: status as LifeStatus } }
    }
    default:
      return { ok: false, why: 'A page has no recap or session notes.' }
  }
}

/** Whether every change for a contradiction has been used or skipped, at least one used. */
export function issueSettled(amendments: Amendment[], issue: string) {
  const mine = amendments.filter((a) => a.issue === issue)
  return mine.length > 0 && mine.every((a) => a.state) && mine.some((a) => a.state === 'used')
}

/** The pages and sessions a list of contradictions names: [[links]] and "Session 19". */
export function namedIn(texts: string[], entities: Entity[], sessions: Session[]) {
  const pages = new Map<string, Entity>()
  const nums = new Set<number>()
  for (const t of texts) {
    for (const m of t.matchAll(/\[\[([^\]|]+)/g)) {
      const e = pageByName(m[1], entities)
      if (e) pages.set(e.id, e)
    }
    for (const m of t.matchAll(/\bsessions?\s+(\d+)/gi)) nums.add(Number(m[1]))
  }
  return { pages: [...pages.values()], sessions: sessions.filter((s) => nums.has(s.number)).sort((a, b) => a.number - b.number) }
}

/** The whole of the part a change is to, as it reads on `target` (for “Whole text”). */
export function wholeOf(a: Amendment, target: Target): string {
  if (target.kind === 'session') {
    const s = target.session
    return a.part === 'recap' ? s.recap : [s.notes, s.happened ?? ''].filter((x) => x.trim()).join('\n\n')
  }
  const e = target.page
  switch (a.part) {
    case 'summary':
      return e.summary
    case 'notes':
      return e.gmNotes
    case 'detail':
      return e.fields.find((f) => f.key.trim().toLowerCase() === (a.detail ?? '').trim().toLowerCase())?.value ?? ''
    case 'status':
      return LIFE_STATUS[e.status ?? 'alive'].label
    default:
      return e.body
  }
}

/** Where two texts differ: what they share at the start and end, and the middle of each. */
export function differ(before: string, after: string) {
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  let end = 0
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
  // Whole words: "reveres" to "honours" is the word, not "revere" to "honour".
  const inWord = (c: string | undefined) => !!c && /[\p{L}\p{N}'’]/u.test(c)
  while (start > 0 && inWord(before[start - 1])) start--
  while (end > 0 && inWord(before[before.length - end])) end--
  return { head: before.slice(0, start), was: before.slice(start, before.length - end), now: after.slice(start, after.length - end), tail: before.slice(before.length - end) }
}

/** A contradiction's changes in the order the GM sees them: pages first, sessions after (asked about once the pages are done). */
export function pagesFirst(amendments: Amendment[], issue: string) {
  const mine = amendments.filter((a) => a.issue === issue)
  const pages = mine.filter((a) => a.session === undefined)
  const sessions = mine.filter((a) => a.session !== undefined)
  return { pages, sessions, pagesDone: pages.every((a) => a.state) }
}

/** While the check writes: how many it has found so far, never the list itself. */
export function checkProgress(text: string) {
  const n = text.split('\n').filter((l) => /^([-*]|\d+[.)])\s+\S/.test(l)).length
  return n ? `Claude has found ${n} so far…` : 'Claude is reading your world…'
}

/** While “Fix with Claude” writes: how many changes and notes so far, never the JSON. */
export function fixProgress(text: string) {
  const changes = (text.match(/"(?:page|session)"\s*:/g) ?? []).length
  const notes = (text.match(/"note"\s*:/g) ?? []).length
  if (!changes && !notes) return 'Claude is working out the changes…'
  const words = [changes ? `${changes} change${changes === 1 ? '' : 's'}` : '', notes ? `${notes} note${notes === 1 ? '' : 's'}` : ''].filter(Boolean)
  return `Claude has proposed ${words.join(' and ')} so far…`
}
