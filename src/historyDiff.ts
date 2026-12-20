/**
 * What changed between two versions of a page, in plain words (the owner's 15e, PAGES-8): which
 * heading or detail, and a few words either side of the change, never raw Markdown or a count of
 * letters. Plain sums, no React; History draws them (GM only, as History is).
 */
import type { Entity } from './db'

/** One change: where it is, and the words around it. */
export interface Change {
  /** “Name”, “Summary”, “Description, under “What the world knows””, “Detail “Faction””, “Tags”… */
  where: string
  /** A few words before the change, as they read now. */
  before?: string
  /** The words the old version had there (struck out when shown). */
  was?: string
  /** The words the page has now (lit when shown). */
  now?: string
  /** A few words after the change. */
  after?: string
  /** A plain note instead of words (“was GM only”). */
  note?: string
}

/** Markdown as a reader reads it: links as their words, no marker lines, no heading marks, no stars. */
export function plainWords(text: string) {
  return text
    .split('\n')
    .filter((l) => !/^\s*:::/.test(l))
    .join('\n')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`>]/g, '')
}

const words = (t: string) => plainWords(t).split(/\s+/).filter(Boolean)
const AROUND = 4
const MOST = 24
const cut = (ws: string[], from: 'start' | 'end') => (ws.length <= MOST ? ws.join(' ') : from === 'start' ? `${ws.slice(0, MOST).join(' ')}…` : `…${ws.slice(-MOST).join(' ')}`)

/** The words that differ between two texts, with a few words either side (one span: from the first difference to the last). */
export function wordChange(was: string, now: string): Omit<Change, 'where'> | undefined {
  const a = words(was)
  const b = words(now)
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  let j = 0
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++
  if (i === a.length && i === b.length) return undefined
  const before = b.slice(Math.max(0, i - AROUND), i)
  const after = b.slice(b.length - j, b.length - j + AROUND)
  return {
    before: before.length ? `${i > AROUND ? '…' : ''}${before.join(' ')}` : undefined,
    was: cut(a.slice(i, a.length - j), 'start') || undefined,
    now: cut(b.slice(i, b.length - j), 'start') || undefined,
    after: after.length ? `${after.join(' ')}${b.length - j + AROUND < b.length ? '…' : ''}` : undefined,
  }
}

/** A text cut at its headings: the words before the first heading, then each heading's part. */
export function sections(text: string): Map<string, string> {
  const out = new Map<string, string>()
  let at = ''
  for (const line of (text ?? '').split('\n')) {
    const h = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line)
    if (h) {
      at = plainWords(h[1]).trim()
      if (!out.has(at)) out.set(at, '')
      continue
    }
    out.set(at, `${out.get(at) ?? ''}${line}\n`)
  }
  return out
}

/** The changes in one long text, part by part under its headings. */
function textChanges(label: string, was: string | undefined, now: string | undefined): Change[] {
  const a = sections(was ?? '')
  const b = sections(now ?? '')
  const out: Change[] = []
  const place = (h: string) => (h ? `${label}, under “${h}”` : label)
  for (const [h, text] of b) {
    if (!a.has(h)) {
      if (h) out.push({ where: place(h), note: 'a new heading', now: cut(words(text), 'start') || undefined })
      else if (text.trim()) out.push({ where: label, ...wordChange('', text) })
      continue
    }
    const c = wordChange(a.get(h)!, text)
    if (c) out.push({ where: place(h), ...c })
  }
  for (const [h, text] of a) if (!b.has(h)) out.push({ where: h ? place(h) : label, note: h ? 'this heading was here' : undefined, was: cut(words(text), 'start') || undefined })
  return out
}

/**
 * Everything that differs from the old version to the page now, in reading order. History is where a
 * page that can't be read any more is mended, so this never throws: a page or a version whose parts
 * aren't what they should be gets one line saying so, and Look and Restore still work.
 */
export function whatChanged(old: Entity, now: Entity | undefined): Change[] {
  if (!now) return []
  try {
    return changesOf(mended(old), mended(now))
  } catch {
    return [{ where: 'This page', note: 'can’t be read as it is now, so what changed can’t be listed' }]
  }
}

const listOf = <T,>(x: T[] | undefined): T[] => (Array.isArray(x) ? x : [])
const textOf = (x: unknown) => (typeof x === 'string' ? x : '')
/** A page with every part this sum reads in the shape it expects (a broken list reads as empty, broken words as none). */
const mended = (e: Entity): Entity => ({
  ...e,
  name: textOf(e.name),
  summary: textOf(e.summary),
  body: textOf(e.body),
  gmNotes: textOf(e.gmNotes),
  fields: listOf(e.fields).filter((f) => f && typeof f.key === 'string').map((f) => ({ ...f, value: textOf(f.value) })),
  tags: listOf(e.tags).filter((t) => typeof t === 'string'),
  revealedTo: e.revealedTo === undefined ? undefined : listOf(e.revealedTo),
  entries: e.entries === undefined ? undefined : listOf(e.entries),
})

function changesOf(old: Entity, now: Entity): Change[] {
  const out: Change[] = []
  if (old.name !== now.name) out.push({ where: 'Name', was: old.name, now: now.name })
  if ((old.summary ?? '') !== (now.summary ?? '')) out.push({ where: 'Summary', ...wordChange(old.summary ?? '', now.summary ?? '') })
  out.push(...textChanges('Description', old.body, now.body))
  out.push(...textChanges('GM notes', old.gmNotes, now.gmNotes))
  if (old.visibility !== now.visibility) out.push({ where: 'Who can see it', note: old.visibility === 'gm' ? 'it was GM only then' : 'it was revealed then' })
  const shownTo = (e: Entity) => [...(e.revealedTo ?? [])].sort().join()
  if (shownTo(old) !== shownTo(now))
    out.push({ where: 'Who can see it', note: old.revealedTo?.length ? `it was shown to ${old.revealedTo.length} player${old.revealedTo.length === 1 ? '' : 's'} by name then` : 'it was shown to no one by name then' })
  const was = new Map((old.fields ?? []).map((f) => [f.key, f.value]))
  const is = new Map((now.fields ?? []).map((f) => [f.key, f.value]))
  for (const [k, v] of is) {
    if (!was.has(k)) out.push({ where: `Detail “${k}”`, note: 'added', now: v || undefined })
    else if (was.get(k) !== v) out.push({ where: `Detail “${k}”`, was: was.get(k) || '(empty)', now: v || '(empty)' })
  }
  for (const [k, v] of was) if (!is.has(k)) out.push({ where: `Detail “${k}”`, note: 'taken off', was: v || undefined })
  if (JSON.stringify(old.fields?.map((f) => f.key)) !== JSON.stringify(now.fields?.map((f) => f.key)) && !out.some((c) => c.where.startsWith('Detail')))
    out.push({ where: 'Details', note: 'in another order' })
  if (JSON.stringify(old.entries) !== JSON.stringify(now.entries)) out.push({ where: 'Table entries', note: `${old.entries?.length ?? 0} then, ${now.entries?.length ?? 0} now` })
  const tagsWent = old.tags.filter((t) => !now.tags.includes(t))
  const tagsCame = now.tags.filter((t) => !old.tags.includes(t))
  if (tagsWent.length || tagsCame.length) out.push({ where: 'Tags', was: tagsWent.join(', ') || undefined, now: tagsCame.join(', ') || undefined })
  return out
}
