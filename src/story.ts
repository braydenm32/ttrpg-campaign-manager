import { blankEntity, CHAPTER_KIND, STORY_KIND, type Entity, type Session, type StoryComment, type StoryNote, type World } from './db'
import { splitSecrets } from './secretText'
import { notesFromPlay } from './sessions'
import { plainLinks } from './text'

/**
 * The story writer's sums (the screens are src/pages/Stories.tsx and src/pages/StoryWriter.tsx).
 *
 * A story is a page of kind 'story', and each chapter a page of kind 'chapter' under it (see
 * STORY_KIND in src/db.ts for why they are pages). The writer's own notes on a chapter (the session
 * it draws on, the moments already dropped in) are in gmScreen.storyNotes, which players never get.
 * No screen code here, so tests can run it directly.
 */

export const isStory = (e: Pick<Entity, 'type' | 'customType'>) => e.type === 'custom' && e.customType === STORY_KIND
export const isChapter = (e: Pick<Entity, 'type' | 'customType'>) => e.type === 'custom' && e.customType === CHAPTER_KIND

/** A new story: private until its writer says otherwise. */
export const newStory = (worldId: string, name: string): Entity => ({ ...blankEntity(worldId, 'custom', name), customType: STORY_KIND })

/** A story's chapters in the order of the book; ones with no place yet come last, oldest first. */
export const chaptersOf = (storyId: string, pages: Entity[]) =>
  pages
    .filter((e) => isChapter(e) && e.parentId === storyId)
    .sort((a, b) => (a.storyOrder ?? Infinity) - (b.storyOrder ?? Infinity) || a.createdAt - b.createdAt || a.id.localeCompare(b.id))

/** The chapters that make up the book: not the ones kept beside it. */
export const inBook = (chapters: Entity[]) => chapters.filter((c) => !c.storyAside)

/** A new chapter at the end of a story. It starts Private, like every new page: a Public story grows only when its writer says so. */
export function newChapter(story: Entity, chapters: Entity[], name = ''): Entity {
  const last = Math.max(0, ...chapters.map((c) => c.storyOrder ?? 0))
  return { ...blankEntity(story.worldId, 'custom', name), customType: CHAPTER_KIND, parentId: story.id, storyOrder: last + 1 }
}

/** A new part at the end of a story: a heading for the chapters after it. Private to start, like a chapter. */
export const newPart = (story: Entity, chapters: Entity[], name = ''): Entity => ({ ...newChapter(story, chapters, name), storyPart: true })

/** The places in the book after moving one chapter up or down: a patch (id to new place) for the ones that changed. */
export function moveChapter(chapters: Entity[], id: string, by: -1 | 1): Record<string, number> {
  const order = chapters.map((c) => c.id)
  const at = order.indexOf(id)
  const to = at + by
  if (at < 0 || to < 0 || to >= order.length) return {}
  ;[order[at], order[to]] = [order[to], order[at]]
  const patch: Record<string, number> = {}
  order.forEach((cid, i) => {
    if (chapters.find((c) => c.id === cid)!.storyOrder !== i + 1) patch[cid] = i + 1
  })
  return patch
}

/** The same after putting a chapter (or a part) right before another one, or last. */
export function placeChapter(chapters: Entity[], id: string, before: string | undefined): Record<string, number> {
  const moved = chapters.find((c) => c.id === id)
  if (!moved || before === id) return {}
  const order = chapters.filter((c) => c.id !== id)
  const at = before === undefined ? order.length : order.findIndex((c) => c.id === before)
  if (at < 0) return {}
  order.splice(at, 0, moved)
  if (order.every((c, i) => c === chapters[i])) return {}
  return Object.fromEntries(order.flatMap((c, i) => (c.storyOrder === i + 1 ? [] : [[c.id, i + 1]])))
}

/** A chapter's name on screen: its own, or "Chapter 3" while it has none. */
export const chapterTitle = (c: Pick<Entity, 'name'>, n: number) => c.name.trim() || `Chapter ${n}`

// ---------------------------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------------------------

/** A page among the chapters that starts a part of the book. */
export const isPart = (e: Pick<Entity, 'storyPart'>) => !!e.storyPart

const WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty']
/** "Part Two", as books write it (figures past twenty). */
export const partLabel = (n: number) => `Part ${WORDS[n] ?? n}`
/** A part's name on screen: "Part Two: The Long Road", or "Part Two" while it has none. */
export const partTitle = (p: Pick<Entity, 'name'>, n: number) => (p.name.trim() ? `${partLabel(n)}: ${p.name.trim()}` : partLabel(n))

/** Where each page of the book sits: a chapter's number (counted through the whole book), a part's number, and the part a chapter is in (0 before the first part). */
export interface Place {
  /** The chapter's number; 0 for a part. */
  n: number
  /** The part's own number, or the number of the part the chapter is in (0: before any part). */
  part: number
}

/** The places of the pages of a book (inBook, in order). Chapters are numbered straight through, parts apart. */
export function placesOf(book: Entity[]) {
  const out = new Map<string, Place>()
  let n = 0
  let part = 0
  for (const c of book) {
    if (isPart(c)) out.set(c.id, { n: 0, part: ++part })
    else out.set(c.id, { n: ++n, part })
  }
  return out
}

/** A page of the book's name on screen, chapter or part. */
export const bookTitle = (c: Pick<Entity, 'name' | 'storyPart'>, at: Place | undefined) => (isPart(c) ? partTitle(c, at?.part || 1) : chapterTitle(c, at?.n || 1))

/** The chapters of a book without its parts. */
export const onlyChapters = (book: Entity[]) => book.filter((c) => !isPart(c))

// ---------------------------------------------------------------------------------------------
// How the book looks: typeface and page size
// ---------------------------------------------------------------------------------------------

export interface StoryFont {
  id: string
  label: string
  /** The font Word is asked for (one that comes with it). */
  word: string
  /** For the ebook and the printed book, with stand-ins. */
  css: string
}
export const STORY_FONTS: StoryFont[] = [
  { id: 'garamond', label: 'Garamond', word: 'Garamond', css: "'EB Garamond', Garamond, Georgia, serif" },
  { id: 'georgia', label: 'Georgia', word: 'Georgia', css: "Georgia, 'Times New Roman', serif" },
  { id: 'times', label: 'Times New Roman', word: 'Times New Roman', css: "'Times New Roman', Times, serif" },
  { id: 'palatino', label: 'Palatino', word: 'Palatino Linotype', css: "'Palatino Linotype', Palatino, 'Book Antiqua', serif" },
  { id: 'sans', label: 'Plain, no serifs (Arial)', word: 'Arial', css: 'Arial, Helvetica, sans-serif' },
]
export const fontOf = (story: Pick<Entity, 'storyFont'>) => STORY_FONTS.find((f) => f.id === story.storyFont) ?? STORY_FONTS[0]

export interface StoryPage {
  id: string
  label: string
  /** Width and height in twentieths of a point (Word's measure: 1440 to the inch). */
  w: number
  h: number
  /** The margin all round, in the same measure. */
  margin: number
  /** For the print window's @page. */
  css: string
  /** The type size in points: smaller pages take smaller type, as printed books do. */
  pt: number
}
export const STORY_PAGES: StoryPage[] = [
  { id: 'a4', label: 'A4', w: 11906, h: 16838, margin: 1440, css: 'A4', pt: 12 },
  { id: 'letter', label: 'US Letter', w: 12240, h: 15840, margin: 1440, css: 'letter', pt: 12 },
  { id: 'a5', label: 'A5 (half of A4)', w: 8391, h: 11906, margin: 1080, css: 'A5', pt: 11 },
  { id: 'trade', label: 'Paperback (6 × 9 in)', w: 8640, h: 12960, margin: 1080, css: '6in 9in', pt: 11 },
  { id: 'pocket', label: 'Pocket book (5 × 8 in)', w: 7200, h: 11520, margin: 900, css: '5in 8in', pt: 10.5 },
]
export const pageOf = (story: Pick<Entity, 'storyPage'>) => STORY_PAGES.find((p) => p.id === story.storyPage) ?? STORY_PAGES[0]

/** The text a reader gets: private passages (":::gm", ":::for") left out. */
export const readersText = (text: string) =>
  splitSecrets(text)
    .filter((seg) => seg.kind === 'text' || seg.kind === 'foryou')
    .map((seg) => seg.body)
    .join('\n')

/** How many words a reader gets: private passages, pictures and Markdown marks don't count. */
export function countWords(text: string) {
  const plain = plainLinks(readersText(text))
    .replace(/^[ \t]*(?:[#>]+|[-*+]|\d+[.)])[ \t]+/gm, '')
    .replace(/[*_~`]+/g, '')
  return plain.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0
}

/** "6,020 words", "1 word". */
export const wordsLabel = (n: number) => `${n.toLocaleString('en')} word${n === 1 ? '' : 's'}`

// ---------------------------------------------------------------------------------------------
// From your sessions
// ---------------------------------------------------------------------------------------------

/** Something from a session that a chapter can take: a moment, a line someone said, a paragraph of the recap… */
export interface Bit {
  /** The same for the same thing every time, so "Used" stays true: an id where there is one, else a mark of the words. */
  key: string
  kind: 'moment' | 'quote' | 'award' | 'recap' | 'note' | 'change'
  text: string
  /** Who said it, or who won the award. */
  who?: string
  /** From the GM's own notes, which players never read (the recap and the highlights are theirs to read). */
  own?: boolean
}

/** A short mark of some words (FNV-1a), for the key of a paragraph that has no id of its own. */
function mark(text: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

/** A text as the things in it that can stand alone: its paragraphs, and each line of a list. Headings, pictures and private passages are left out. */
export function paragraphsOf(text: string): string[] {
  const out: string[] = []
  for (const block of readersText(text).split(/\n[ \t]*\n/)) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean)
    if (!lines.length) continue
    const listed = lines.filter((l) => /^(?:[-*+]|\d+[.)])[ \t]+/.test(l))
    const parts = listed.length === lines.length ? lines.map((l) => l.replace(/^(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/, '')) : [lines.filter((l) => !/^#{1,6}[ \t]/.test(l) && !/^(?:[-*_][ \t]*){3,}$/.test(l)).join(' ')]
    for (const p of parts) {
      const clean = p.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/^>+[ \t]*/, '').trim()
      if (clean.replace(/[^\p{L}\p{N}]/gu, '').length >= 3) out.push(clean)
    }
  }
  return out
}

/**
 * Everything a session holds that a story can draw on, in the order a writer wants it: the moments
 * and quotes noted in its Wrap up, the recap the players read, then the GM's own notes on what
 * happened and what changed in the world (marked `own`, since players never read those).
 */
export function sessionBits(s: Pick<Session, 'highlights' | 'recap' | 'ledger' | 'notes' | 'happened' | 'startedAt' | 'playedAt' | 'playStart'>): Bit[] {
  const out: Bit[] = []
  for (const h of s.highlights ?? []) if (h.text.trim()) out.push({ key: `h:${h.id}`, kind: h.kind, text: h.text.trim(), who: h.who?.trim() || undefined })
  for (const p of paragraphsOf(s.recap ?? '')) out.push({ key: `r:${mark(p)}`, kind: 'recap', text: p })
  for (const p of paragraphsOf(notesFromPlay(s))) out.push({ key: `n:${mark(p)}`, kind: 'note', text: p, own: true })
  for (const l of s.ledger ?? []) if (l.text.trim()) out.push({ key: `l:${l.id}`, kind: 'change', text: l.text.trim(), own: true })
  const seen = new Set<string>()
  return out.filter((b) => !seen.has(b.key) && !!seen.add(b.key))
}

/** What a bit is called on its line. */
export const BIT_LABEL: Record<Bit['kind'], string> = { moment: 'Moment', quote: 'Quote', award: 'Award', recap: 'Recap', note: 'Your notes', change: 'What changed' }

/** The words that go into the chapter: a quote keeps its marks and who said it; the rest go in as written, for the writer to rework. */
export function dropText(b: Bit) {
  if (b.kind === 'quote') return `“${b.text.replace(/^["“]|["”]$/g, '')}”${b.who ? ` (${b.who})` : ''}`
  if (b.kind === 'award') return b.who ? `${b.text}: ${b.who}` : b.text
  return b.text
}

/** The writer's notes on a chapter. */
export const storyNote = (world: Pick<World, 'gmScreen'> | null | undefined, chapterId: string): StoryNote => world?.gmScreen?.storyNotes?.[chapterId] ?? {}

/** The GM screen with a chapter's notes changed (or, with null, taken away with its chapter). */
export function withStoryNote(world: Pick<World, 'gmScreen'>, chapterId: string, patch: Partial<StoryNote> | null) {
  const gm = { pages: [], rolls: [], ...(world.gmScreen ?? {}) }
  const notes = { ...(gm.storyNotes ?? {}) }
  if (patch === null) delete notes[chapterId]
  else {
    const next = { ...(notes[chapterId] ?? {}), ...patch }
    if (!next.session) delete next.session
    if (!next.used?.length) delete next.used
    if (!next.comments?.length) delete next.comments
    if (Object.keys(next).length) notes[chapterId] = next
    else delete notes[chapterId]
  }
  return { ...gm, storyNotes: Object.keys(notes).length ? notes : undefined }
}

/** A chapter's comments with one added (when it isn't there and the patch is whole), changed, or taken out (null). */
export function withComment(list: StoryComment[], id: string, patch: Partial<StoryComment> | null): StoryComment[] {
  if (patch === null) return list.filter((c) => c.id !== id)
  if (list.some((c) => c.id === id)) return list.map((c) => (c.id === id ? { ...c, ...patch, id } : c))
  if (typeof patch.quote !== 'string' || typeof patch.text !== 'string') return list
  return [...list, { at: Date.now(), ...patch, id, quote: patch.quote, text: patch.text }]
}

/** Every bit already dropped into any chapter of a story. */
export const usedIn = (world: Pick<World, 'gmScreen'> | null | undefined, chapters: Entity[]) => new Set(chapters.flatMap((c) => storyNote(world, c.id).used ?? []))

// ---------------------------------------------------------------------------------------------
// Chapters players send
// ---------------------------------------------------------------------------------------------

/**
 * A player's chapter travels as a "new page" suggestion (public.suggest_page keeps a name, a line
 * and a text): the line says which story it is for, in this form, with the GM's id of the story.
 * An app from before stories shows it as a suggested page with that line under its name.
 */
const PIECE = /^story:([\w@-]{6,80})$/
export const pieceLine = (storyId: string) => `story:${storyId.replace(/@m[0-9a-f]{8}$/, '')}`
/** The story a suggestion is a chapter for (the GM's id of it), if it is one. */
export const pieceStory = (s: { name?: string; summary?: string; base?: unknown }) => (s.base ? undefined : s.summary?.trim().match(PIECE)?.[1])

// ---------------------------------------------------------------------------------------------
// Check for inconsistencies
// ---------------------------------------------------------------------------------------------

/** Words before a person's own name that are no part of it: “Queen Isolde Varn” is Isolde to the story. */
const TITLES = new Set(
  'the a an queen king prince princess lord lady sir dame duke duchess count countess baron baroness earl captain capt general commander mother father brother sister aunt uncle old young master mistress madam madame mister mr mrs ms miss doctor dr professor high saint st elder archmage magister barge-mother'.split(' '),
)

/**
 * The plain names a page also goes by in prose (WORLDBUILDING-6): a person's first name (“Isolde” for
 * “Queen Isolde Varn”) when no other page has it, and any page's name without its “The” (“Barge
 * Clans”). A first name counts only written with a capital, so “Will” or “Rose” in a sentence isn't
 * taken for someone unless it starts with one.
 */
function plainNames(pages: Entity[]) {
  const first = new Map<string, Entity | null>()
  for (const e of pages) {
    if (e.template || (e.type !== 'npc' && e.type !== 'pc')) continue
    const word = e.name
      .trim()
      .split(/\s+/)
      .find((w) => !TITLES.has(w.toLowerCase()))
    if (!word || word.length < 3 || word.trim().toLowerCase() === e.name.trim().toLowerCase()) continue
    const key = word.toLowerCase()
    first.set(key, first.has(key) && first.get(key)?.id !== e.id ? null : e)
  }
  // A first name that is also another page's whole name or other name is that page's.
  for (const e of pages) for (const n of [e.name, ...(e.aliases ?? [])]) if (first.get(n.trim().toLowerCase())?.id !== e.id) first.delete(n.trim().toLowerCase())
  const byPage = new Map<string, { first?: string; plain?: string }>()
  for (const [key, e] of first) if (e) byPage.set(e.id, { first: key })
  for (const e of pages) {
    const plain = e.name.trim().replace(/^the\s+/i, '')
    if (plain !== e.name.trim() && plain.length >= 4) byPage.set(e.id, { ...byPage.get(e.id), plain: plain.toLowerCase() })
  }
  return byPage
}

const wordAt = (lower: string, at: number, len: number) => {
  const before = lower[at - 1]
  const after = lower[at + len]
  return !(before && /[\p{L}\p{N}]/u.test(before)) && !(after && /[\p{L}\p{N}]/u.test(after))
}

/**
 * The world's pages a text names: by [[link]], or by a name (or nickname) of four letters or more
 * written out, or by a plain name (`plainNames`: a person's first name, a name without its “The”).
 * Most-named first.
 */
export function pagesNamedIn(text: string, pages: Entity[], limit = 40): Entity[] {
  const plain = plainLinks(text)
  const lower = plain.toLowerCase()
  const also = plainNames(pages)
  const hits: { e: Entity; n: number }[] = []
  for (const e of pages) {
    if (e.template || e.type === 'table') continue
    let n = 0
    const counted = new Set<number>()
    for (const name of [e.name, ...(e.aliases ?? []), also.get(e.id)?.plain ?? '']) {
      const needle = name.trim().toLowerCase()
      if (needle.length < 4) continue
      for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + needle.length))
        if (wordAt(lower, at, needle.length) && !counted.has(at)) {
          counted.add(at)
          n++
        }
    }
    // A first name: with a capital, and not where a longer name of this page already starts.
    const firstName = also.get(e.id)?.first
    if (firstName)
      for (let at = lower.indexOf(firstName); at >= 0; at = lower.indexOf(firstName, at + firstName.length))
        if (wordAt(lower, at, firstName.length) && /\p{Lu}/u.test(plain[at]) && ![...counted].some((c) => c <= at && at < c + e.name.length)) n++
    if (n) hits.push({ e, n })
  }
  return hits.sort((a, b) => b.n - a.n || a.e.name.localeCompare(b.e.name)).slice(0, limit).map((h) => h.e)
}

const clip = (text: string, most: number) => (text.length > most ? `${text.slice(0, most).trimEnd()}\n[…cut short]` : text)

/**
 * The message for "Check for inconsistencies": the story (or one chapter of it), then the writer's
 * own notes on everything it names and on the sessions it draws on. It asks for a list of things
 * that don't agree and nothing else: no rewriting, no next chapter.
 */
export function checkPrompt(o: {
  world: Pick<World, 'name'>
  story: Pick<Entity, 'name'>
  /** The chapters to check, in order, each with its number in the book. */
  chapters: { n: number; chapter: Entity }[]
  /** Whether that is the whole story. */
  whole: boolean
  /** Each page the text names, written out (pageText in src/ai/worldText.ts). */
  pages: string[]
  /** Each session it draws on, written out (sessionText). */
  sessions: string[]
}) {
  const what = o.whole ? `my story “${o.story.name}”` : o.chapters.length === 1 ? `a chapter of my story “${o.story.name}”` : `part of my story “${o.story.name}”`
  const text = o.chapters.map(({ n, chapter }) => `## ${n}. ${chapterTitle(chapter, n)}${chapter.storyBy ? ` (written by ${chapter.storyBy})` : ''}\n\n${plainLinks(chapter.body).trim() || '(nothing written yet)'}`).join('\n\n')
  return [
    `Please act as a careful continuity editor. Below is ${what}, set in my world “${o.world.name}”. After it come my own notes on the people, places and things it names${o.sessions.length ? ', and on the game sessions it draws on' : ''}.`,
    '',
    'Find inconsistencies, and nothing else:',
    '- where the story disagrees with my notes (names and how they are spelt, who is alive or dead, who was where, dates and the order of events, distances, what someone knows or owns, how things work in this world);',
    '- where the story disagrees with itself.',
    '',
    'For each one: quote the line from the story, say what it disagrees with and where that is written, and suggest the smallest change that would fix it. Put the most serious first. Things in the story that are simply not in my notes go in a second, shorter list headed “Not in your notes”: they may be new rather than wrong.',
    '',
    'Do not rewrite the story, continue it, or comment on its style. Passages marked ":::gm" in the story are my private notes to myself, not part of the story. Notes marked secret are true but hidden from the players; the story may reveal them on purpose. If everything agrees, say so in one line.',
    '',
    '<story>',
    text,
    '</story>',
    '',
    '<my_notes>',
    o.pages.length ? o.pages.map((p) => clip(p, 3000)).join('\n\n---\n\n') : '(The story names no page of my world.)',
    '</my_notes>',
    ...(o.sessions.length ? ['', '<sessions>', o.sessions.map((s) => clip(s, 6000)).join('\n\n---\n\n'), '</sessions>'] : []),
  ].join('\n')
}
