import { strToU8, zipSync } from 'fflate'
import { blankEntity, db, ENTITY_LABELS, isStoryPage, newId, typeLabel, type Entity, type EntityType } from './db'
import { imageSize, saveFileAsAsset } from './hooks'
import { above, canHold, isPartOf, isPlace, sameKind } from './nesting'
import { stripSecrets } from './Markdown'
import { IMPORT_ZIP, openZip } from './zipSafe'
import { saveFile } from './saveFile'
import { PIN_COLOURS } from './mapLineKinds'
import { importPoints, mapSum, type ImportMade } from './lastImport'
import { eachText, heldInAll, holdPictures } from './heldPictures'

/**
 * Bringing pages in from other tools, and out again as Markdown.
 *  - Obsidian, or any folder of Markdown notes: one page per note, the type guessed from its
 *    folder or a "type:" line at the top. Obsidian %%comments%% and [!secret] callouts become GM-only passages.
 *  - Kanka: the campaign export (a .zip of JSON files, one folder per kind of entity).
 *  - World Anvil: the world export (a .zip of JSON articles written in World Anvil's BBCode).
 *  - Foundry VTT: a world's folder, a compendium or "Export Data" files (src/foundry/): journals,
 *    scenes as maps with their notes as pins, actors and roll tables.
 * Formats change over time, so every reader is forgiving: anything it can't make sense of is skipped
 * and counted. Everything imported starts GM only.
 */

export interface ImportedPage {
  key: string
  name: string
  type: EntityType
  summary: string
  body: string
  tags: string[]
  fields: { key: string; value: string; gm?: boolean }[]
  /** Other names (GM only), and tags only the GM sees, from our own Markdown export. */
  aliases?: string[]
  gmTags?: string[]
  /** The key or name of the page this one sits inside (a place, as a rule). */
  parent?: string
  /**
   * Keys or names of pages this one may be part of, best first: a "parent" it names, then its
   * folders, nearest first. The first that is a page of its own kind wins (a faction under a
   * faction); the rest are ignored, so a folder that isn't a page changes nothing.
   */
  partOf?: string[]
  status?: Entity['status']
  image?: { name: string; blob: Blob }
  /** From our own Markdown export: a table's lines, a quest's steps and rewards, clocks, an event's date, who carries an item. */
  entries?: string[]
  /** A table's die, "each line once" and "players can roll" (our own export). */
  table?: Pick<Entity, 'tableDie' | 'tableOnce' | 'playersRoll'>
  objectives?: { text: string; done: boolean; known: boolean }[]
  rewards?: { text: string; given: boolean; known: boolean }[]
  clocks?: { name: string; filled: number; segments: number; known: boolean }[]
  questStatus?: Entity['questStatus']
  eventDate?: string
  eventEra?: Entity['eventEra']
  eventWhen?: Entity['eventWhen']
  eventEnd?: Entity['eventEnd']
  /** The name of the age of history an event belongs to (matched to the world's ages). */
  eventAge?: string
  /** "party", or the key or name of the character who carries it. */
  heldBy?: string
  quantity?: number
}

/**
 * A map coming in (Foundry VTT's scenes): its picture, or the path it had in the other tool while
 * that file hasn't been picked yet, and its pins. Places are fractions of the picture, 0 to 1 from its
 * left and its top, so they fit whatever size the picture turns out to be.
 */
export interface ImportedMap {
  key: string
  name: string
  image?: { name: string; blob: Blob }
  missing?: string
  pins: { across: number; down: number; label: string; page?: string }[]
  /** Squares: how wide one is and where the lines start, as fractions of the picture's width and height. */
  grid?: { across: number; left: number; top: number; feet?: number }
}

export interface ImportPlan {
  source: string
  pages: ImportedPage[]
  maps?: ImportedMap[]
  skipped: number
  /** Markdown: the folder every note sits in (a vault picked as a folder), left off where a note is remembered. */
  root?: string
}

export type ImportSource = 'markdown' | 'kanka' | 'worldanvil' | 'foundry'

/** What an import takes out of a .zip: notes, JSON, pictures and Foundry's data files. Anything else is only counted as skipped. */
const UNPACKED = /\.(md|markdown|json|png|jpe?g|gif|webp|svg|avif|db|ldb|log)$/i

/** Every file picked (folders keep their paths), with .zip files opened up (within the limits in zipSafe.ts). */
export async function readFiles(list: File[]): Promise<Map<string, Blob>> {
  const out = new Map<string, Blob>()
  for (const f of list) {
    const path = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name
    if (/\.zip$/i.test(f.name)) {
      if (f.size > IMPORT_ZIP.total) throw new Error(`${f.name} is too big to open here (over 1 GB). Unzip it, then pick the files or the folder inside instead.`)
      const zip = openZip(new Uint8Array(await f.arrayBuffer()), IMPORT_ZIP)
      for (const e of zip.entries) if (!e.name.endsWith('/')) out.set(e.name, UNPACKED.test(e.name) ? new Blob([zip.read(e)], { type: mimeOf(e.name) }) : new Blob())
    } else out.set(path, f)
  }
  return out
}

/** Windows (\r\n) and old Mac (\r) line endings as plain \n, so a stray \r can't end a secret passage for the server and not for the app. */
const plainNewlines = (s: string) => s.replace(/\r\n?/g, '\n')

/**
 * Text as a GM-only passage. A line in it that starts ":::" would end the passage early (or start
 * another), and what follows would reach players once the page is revealed, so such a line gets a
 * backslash in front. Markdown still shows it as it was ("\:" reads as ":").
 */
export function gmOnly(text: string) {
  return `:::gm\n${plainNewlines(text).replace(/^([ \t]*):::/gm, '$1\\:::')}\n:::`
}

/** Stands in for a piece of text while the text around it is worked on; never left in what's imported. */
const MARK = '\uE000'
const MARKS = /[\uE000\uE002]/g

function mimeOf(path: string) {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  return (
    { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', md: 'text/markdown', json: 'application/json' }[ext] ??
    'application/octet-stream'
  )
}

const isImage = (p: string) => /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(p)
const baseName = (p: string) => p.split('/').pop() ?? p

// ---------- types ----------

const TYPE_WORDS: [RegExp, EntityType][] = [
  [/\b(pcs?|player ?characters?|party)\b/i, 'pc'],
  [/\b(npcs?|characters?|people|persons?|creatures?)\b/i, 'npc'],
  [/\b(locations?|places?|regions?|cities|city|towns?|villages?|settlements?|geography|buildings?|landmarks?|dungeons?|planes?|countries|country|kingdoms?)\b/i, 'location'],
  [/\b(factions?|organi[sz]ations?|guilds?|groups?|families|family|houses?|military)\b/i, 'faction'],
  [/\b(items?|artifacts?|artefacts?|loot|equipment|weapons?|objects?|vehicles?|documents?)\b/i, 'item'],
  [/\b(events?|history|conflicts?|battles?|wars?|timelines?)\b/i, 'event'],
  [/\b(quests?|missions?|plots?|adventures?)\b/i, 'quest'],
  [/\b(shops?|taverns?|inns?|stores?|markets?)\b/i, 'shop'],
  [/\b(deit(?:y|ies)|gods?|religions?|pantheons?)\b/i, 'deity'],
  [/\b(threads?|hooks?|rumou?rs?)\b/i, 'quest'],
]

/** A best guess at the page type from a type name, folder or template. Unknown things become lore. */
export function guessType(...hints: (string | undefined)[]): EntityType {
  for (const h of hints) {
    if (!h) continue
    const t = h.replace(/[_-]+/g, ' ')
    for (const type of Object.keys(ENTITY_LABELS) as EntityType[]) {
      const l = ENTITY_LABELS[type]
      if (type !== 'custom' && (t.toLowerCase() === type || t.toLowerCase() === l.one.toLowerCase() || t.toLowerCase() === l.many.toLowerCase())) return type
    }
    for (const [re, type] of TYPE_WORDS) if (re.test(t)) return type
  }
  return 'lore'
}

// ---------- Markdown / Obsidian ----------

function frontmatter(text: string): { data: Record<string, string | string[]>; body: string } {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!m) return { data: {}, body: text }
  const data: Record<string, string | string[]> = {}
  let listKey = ''
  for (const line of m[1].split(/\r?\n/)) {
    const item = line.match(/^\s*-\s+(.*)$/)
    if (item && listKey) {
      const list = Array.isArray(data[listKey]) ? (data[listKey] as string[]) : []
      list.push(unquote(item[1]))
      data[listKey] = list
      continue
    }
    const kv = line.match(/^([\w ][\w -]*?)\s*:\s*(.*)$/)
    if (!kv) continue
    const key = kv[1].trim().toLowerCase()
    const v = kv[2].trim()
    listKey = v ? '' : key
    if (v.startsWith('[') && v.endsWith(']') && !v.startsWith('[[')) data[key] = v.slice(1, -1).split(',').map((x) => unquote(x.trim())).filter(Boolean)
    else data[key] = unquote(v)
  }
  return { data, body: text.slice(m[0].length) }
}

const unquote = (s: string) => s.replace(/^["'](.*)["']$/, '$1')
const asList = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? v.split(/[,\s]+/).filter(Boolean) : [])
const linkName = (v: string | string[] | undefined) => {
  const s = Array.isArray(v) ? v[0] : v
  return s?.replace(/^\[\[|\]\]$/g, '').split('|')[0].split('#')[0].split('/').pop()?.trim()
}

/**
 * Our Markdown export marks GM-only details with this in front of the name ("gm-True identity"), so
 * importing it back keeps them GM only instead of making them details players can see.
 */
const GM_PREFIX = 'gm-'
const GM_TAGS_KEY = 'gm-tags'

/** A line that starts an Obsidian callout: what stands before it, its ">" marks, its kind, and its title ("> [!secret]- Who she is"). */
const CALLOUT = /^([ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)*)((?:>[ \t]*)+)\[!([^\]|]+)(?:\|[^\]]*)?\][+-]?[ \t]*(.*)$/
/** The kinds that mean "not for players": [!secret], [!gm], [!dm-notes], [!spoiler], [!hidden], [!private]… */
const SECRET_KIND = /(^|[^a-z])((gm|dm)([ _-]?(only|notes?|secrets?|info))?|secrets?|spoilers?|hidden|private)(?![a-z])/i
/** An ordinary callout whose title says the same: "> [!note] GM only". */
const SECRET_TITLE = /^\W*(((gm|dm)|game ?master|dungeon ?master)('?s)?([ _-]*(only|notes?|secrets?|info))?|secrets?|spoilers?)\W*$/i
/** A line straight after a callout that starts something of its own, so it isn't the end of the callout's last paragraph. */
const OWN_LINE = /^[ \t]*(#{1,6}[ \t]|[-*+][ \t]|\d+[.)][ \t]|```|~~~|:::|([-*_])([ \t]*\2){2,}[ \t]*$)/

/** Whether a callout's first line says it is not for players, by its kind or its title. */
const isSecretCallout = (m: RegExpMatchArray, plain: (t: string) => string) => SECRET_KIND.test(m[3]) || SECRET_TITLE.test(plain(m[4]))

/** Whether each line is inside a block of code (its fences counted in), where marks are only letters. */
function inCode(lines: string[]) {
  let fence = ''
  return lines.map((line) => {
    const f = line.match(/^[ \t]*(?:>[ \t]*)*(`{3,}|~{3,})/)?.[1]
    if (!fence) return !!(fence = f ?? '')
    if (f && f[0] === fence[0] && f.length >= fence.length) fence = ''
    return true
  })
}

/**
 * Obsidian's highlights ("==so==") as plain words: the app has no highlighter, so the signs were only
 * in the way (FIRSTRUN-16). Never inside code or a link's address. Done before anything secret is looked
 * for, and a line that would then start ":::" is left alone, so it can't end a secret passage early.
 */
function withoutHighlights(text: string) {
  const lines = text.split('\n')
  const code = inCode(lines)
  return lines
    .map((line, i) => {
      if (code[i] || !line.includes('==')) return line
      const kept: string[] = []
      const tidy = line
        .replace(/(`+)[^`]*\1|\]\([^)]*\)/g, (m) => `\uE002${kept.push(m) - 1}\uE002`)
        .replace(/==(?![\s=])(.*?[^\s=])==(?!=)/g, '$1')
        .replace(/\uE002(\d+)\uE002/g, (_m, n: string) => kept[Number(n)])
      return /^[\s>]*:::/.test(tidy) ? line : tidy
    })
    .join('\n')
}

/**
 * Every callout that isn't for the GM ("> [!note] The bridge") as the quote it is in Markdown, with its
 * title as a bold line over its words; one with no title is headed with its kind, as Obsidian shows it.
 */
function calloutsAsQuotes(text: string, plain: (t: string) => string) {
  const lines = text.split('\n')
  const code = inCode(lines)
  const out: string[] = []
  // How deep the secret callout is that these lines are in (secretCallouts takes them by the same sum); 0: none.
  let secret = 0
  for (let i = 0; i < lines.length; i++) {
    const m = code[i] ? null : lines[i].match(CALLOUT)
    const inside = secret ? withinQuote(lines[i], secret) : undefined
    if (!inside) secret = 0
    // One less deep that still belongs to a secret one straight above it is left as it is: an empty line put
    // under its title would end the secret there, and the words after it would be open.
    if (!m || isSecretCallout(m, plain) || (inside && inside.marks < secret)) {
      if (!secret && m && isSecretCallout(m, plain)) secret = m[2].split('>').length - 1
      out.push(lines[i])
      continue
    }
    const kind = m[3].trim().replace(/[-_]+/g, ' ')
    const title = m[4].trim() || kind.charAt(0).toUpperCase() + kind.slice(1)
    const marks = m[1].replace(/[^ \t]/g, ' ') + m[2].trimEnd()
    out.push(`${m[1]}${m[2]}${/[*_\uE000]/.test(title) ? title : `**${title}**`}`)
    const next = lines[i + 1]
    if (!next?.trim()) continue
    // The words under it are a paragraph of their own; ones written without a ">" still belong to the box.
    if (/^[ \t]*>/.test(next)) out.push(marks)
    else if (!OWN_LINE.test(next)) out.push(marks, `${marks} ${lines[++i]}`)
  }
  return out.join('\n')
}

/** The first line of a note, when it is only the page's name again as a heading, taken off: the page has its name at the top (FIRSTRUN-16). */
function withoutItsTitle(text: string, name: string) {
  const first = text.match(/^\s*#{1,2}[ \t]+(.+?)[ \t]*#*[ \t]*(?:\n|$)/)
  const said = (s: string) => s.replace(/[*_]/g, '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').trim().toLowerCase()
  return first && said(first[1]) === said(name) ? text.slice(first[0].length).trim() : text
}

/** A line read as part of a callout `deep` quotes deep: how many of the ">" it has, and the words after them. Undefined where it isn't part of it any more. */
function withinQuote(line: string, deep: number) {
  let rest = line
  let marks = 0
  while (marks < deep && /^[ \t]*>/.test(rest)) {
    rest = rest.replace(/^[ \t]*> ?/, '')
    marks++
  }
  return marks < deep && (!rest.trim() || OWN_LINE.test(rest)) ? undefined : { marks, rest }
}

/**
 * Obsidian's callouts for the GM ("> [!secret] She is a spy", with any "> " lines under it) as GM-only
 * passages, so a secret kept that way never becomes page text players read once the page is revealed
 * (JOURNEYS-1). A line straight under the callout with no ">" still belongs to it, as Obsidian reads it.
 * Every other callout is a quote by now (calloutsAsQuotes). `plain` puts back what the text's marks stand for.
 */
function secretCallouts(text: string, plain: (t: string) => string) {
  const out: string[] = []
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(CALLOUT)
    if (!m || !isSecretCallout(m, plain)) {
      out.push(lines[i])
      continue
    }
    const deep = m[2].split('>').length - 1
    const inside: string[] = []
    while (i + 1 < lines.length) {
      const part = withinQuote(lines[i + 1], deep)
      if (!part) break
      inside.push(part.rest)
      i++
    }
    const title = m[4].trim()
    const under = inside.join('\n').trim()
    // The title is a heading over the words under it, or, on its own, the whole secret.
    const secret = title && under ? `${/[*_\uE000]/.test(title) ? title : `**${title}**`}\n\n${under}` : title || under
    if (m[1].trim()) out.push(m[1].trimEnd())
    if (secret) out.push('', gmOnly(plain(secret)), '')
  }
  return out.join('\n')
}

/** Obsidian's extras turned into ours: tidy [[links]], %%comments%% and secret callouts as GM-only, embedded pictures pulled out. */
function convertObsidian(body: string, images: string[]) {
  // Comments are found in the text as written, before anything else changes it. A comment never
  // closed hides the rest of the note, as it does in Obsidian. They wait as marks while the secret
  // callouts are found, so one can sit inside the other and both stay secret.
  const comments: string[] = []
  const written = withoutHighlights(body.replace(MARKS, ''))
    .split('%%')
    .map((part, i) => (i % 2 ? `${MARK}${comments.push(part) - 1}${MARK}` : part))
    .join('')
  const plain = (t: string) => t.replace(/\uE000(\d+)\uE000/g, (_m, i: string) => comments[Number(i)])
  const text = secretCallouts(calloutsAsQuotes(written, plain), plain).replace(
    /\uE000(\d+)\uE000/g,
    (_m, i: string) => `\n${gmOnly(comments[Number(i)].trim())}\n`,
  )
  // Embeds come out of the text (the first picture can become the page's picture), but only where
  // players could see them: one inside a secret passage stays put, so a secret picture never ends up
  // as the picture on the page.
  const embeds: string[] = []
  const marked = text.replace(/!\[\[[^\]|]+(?:\|[^\]]*)?\]\]|!\[[^\]]*\]\([^)]+\)/g, (m) => `${MARK}${embeds.push(m) - 1}${MARK}`)
  const shown = new Set(stripSecrets(marked).match(/\uE000\d+\uE000/g))
  return marked
    .replace(/\uE000(\d+)\uE000/g, (t, i: string) => (shown.has(t) ? pullPicture(embeds[Number(i)], images) : embeds[Number(i)]))
    .replace(/\[\[([^\]|#]*)(#[^\]|]*)?(\|[^\]]*)?\]\]/g, (_m, name: string, _h, alias?: string) => `[[${name.split('/').pop()!.trim()}${alias ?? ''}]]`)
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** An embed taken out of the text, noting its file if it's a picture in the vault. A web picture stays as it is. */
function pullPicture(embed: string, images: string[]) {
  const wiki = embed.match(/^!\[\[([^\]|]+)/)
  if (wiki) {
    if (isImage(wiki[1])) images.push(wiki[1].trim())
    return ''
  }
  const file = embed.match(/\]\(([^)]+)\)$/)![1].trim()
  if (/^https?:/.test(file)) return embed
  try {
    images.push(decodeURIComponent(file))
  } catch {
    images.push(file)
  }
  return ''
}

/**
 * The lists our Markdown export writes under the page's text ("## Table lines", "## Quest steps",
 * "## Clocks (GM only)"…), one "- " line each. Reading a note back, they come out of the text and go
 * back where they were. Only the lists a page of that kind has are read; any other heading stays text.
 */
const LISTS = { lines: 'Table lines', steps: 'Quest steps', rewards: 'Rewards', clocks: 'Clocks' } as const
type ListName = keyof typeof LISTS
const GM_LIST = ' (GM only)'

function takeLists(text: string, wanted: ListName[]) {
  const found: Partial<Record<ListName, { item: string; known: boolean }[]>> = {}
  const out: string[] = []
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i].match(/^##\s+(.+?)\s*$/)
    const name = head && wanted.find((n) => head[1] === LISTS[n] || head[1] === LISTS[n] + GM_LIST)
    if (!name) {
      out.push(lines[i])
      continue
    }
    const known = !head![1].endsWith(GM_LIST)
    const list = (found[name] ??= [])
    while (i + 1 < lines.length && /^(\s*|- .*)$/.test(lines[i + 1])) {
      i++
      if (lines[i].startsWith('- ')) list.push({ item: lines[i].slice(2), known })
    }
  }
  return { found, text: out.join('\n').replace(/\n{3,}/g, '\n\n').trim() }
}

const ticked = (item: string) => {
  const m = item.match(/^\[([ xX])\]\s+(.*)$/)
  return m ? { text: m[2].trim(), done: m[1] !== ' ' } : { text: item.trim(), done: false }
}

/** An event's date, era and age, a quest's status and an item's holder, from our export's front matter. */
const KIND_KEYS: Partial<Record<EntityType, string[]>> = {
  event: ['date', 'era', 'calendar date', 'calendar end', 'age'],
  quest: ['quest status'],
  item: ['held by', 'quantity'],
  table: ['roll with', 'each line once', 'players can roll'],
}

/** "yes", "true" or "on" in front matter. */
const yes = (v: string) => /^(yes|true|on|y)$/i.test(v.trim())

const SKIP_KEYS = new Set(['title', 'name', 'tags', 'tag', 'type', 'aliases', 'alias', 'summary', 'description', 'cssclass', 'cssclasses', 'publish', 'location', 'parent', 'part of', 'located in', 'image', 'status', 'visibility', GM_TAGS_KEY])

export async function planMarkdown(files: Map<string, Blob>): Promise<ImportPlan> {
  const pages: ImportedPage[] = []
  let skipped = 0
  const byName = new Map<string, Blob>()
  for (const [p, b] of files) if (isImage(p)) byName.set(baseName(p).toLowerCase(), b)
  for (const [path, blob] of files) {
    if (/(^|\/)\.(obsidian|trash)\//.test(path) || /(^|\/)\./.test(baseName(path))) continue
    if (!/\.(md|markdown)$/i.test(path)) {
      if (!isImage(path)) skipped++
      continue
    }
    const { data, body } = frontmatter(plainNewlines(await blob.text()))
    const images: string[] = []
    const text = convertObsidian(body, images)
    const folders = path.split('/').slice(0, -1).reverse()
    const name = (typeof data.title === 'string' && data.title) || (typeof data.name === 'string' && data.name) || baseName(path).replace(/\.(md|markdown)$/i, '')
    const imageName = linkName(data.image) ?? images[0]
    const imageBlob = imageName ? byName.get(baseName(imageName).toLowerCase()) : undefined
    const tags = [...asList(data.tags), ...asList(data.tag)].map((t) => t.replace(/^#/, ''))
    const type = guessType(typeof data.type === 'string' ? data.type : undefined, ...folders, ...tags)
    const kindKeys = new Set(KIND_KEYS[type] ?? [])
    const one = (k: string) => (typeof data[k] === 'string' ? (data[k] as string).trim() : '')
    const fields = Object.entries(data)
      .filter(([k, v]) => !SKIP_KEYS.has(k) && !kindKeys.has(k) && (typeof v === 'string' ? v.trim() : v.length))
      .map(([k, v]) => {
        const gm = k.startsWith(GM_PREFIX) && k.length > GM_PREFIX.length
        const key = gm ? k.slice(GM_PREFIX.length).trim() : k
        return { key: key[0].toUpperCase() + key.slice(1), value: Array.isArray(v) ? v.join(', ') : v, ...(gm ? { gm: true } : {}) }
      })
    // Other names can have spaces in them, so a plain line is split at commas only.
    const names = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? v.split(',') : []).map((a) => a.trim()).filter(Boolean)
    const aliases = [...names(data.aliases), ...names(data.alias)]
    const gmTags = asList(data[GM_TAGS_KEY])
    const wanted: ListName[] = ['clocks', ...(type === 'table' ? ['lines' as const] : []), ...(type === 'quest' ? ['steps' as const, 'rewards' as const] : [])]
    const { found, text: rest } = takeLists(text, wanted)
    const when = one('calendar date').match(/^(-?\d+)-(\d+)-(\d+)$/)
    const end = one('calendar end').match(/^(-?\d+)-(\d+)-(\d+)$/)
    const era = one('era').toLowerCase()
    const quest = one('quest status').toLowerCase()
    const qty = Number(one('quantity'))
    const held = one('held by')
    pages.push({
      key: path,
      name: name.trim(),
      type,
      summary: typeof data.summary === 'string' ? data.summary : typeof data.description === 'string' ? data.description : '',
      body: withoutItsTitle(rest, name),
      ...(found.lines ? { entries: found.lines.map((l) => l.item) } : {}),
      ...(type === 'table' && (one('roll with') || yes(one('each line once')) || yes(one('players can roll')))
        ? { table: { ...(one('roll with') ? { tableDie: one('roll with').slice(0, 20) } : {}), ...(yes(one('each line once')) ? { tableOnce: true } : {}), ...(yes(one('players can roll')) ? { playersRoll: true } : {}) } }
        : {}),
      ...(found.steps ? { objectives: found.steps.map((l) => ({ ...ticked(l.item), known: l.known })) } : {}),
      ...(found.rewards ? { rewards: found.rewards.map((l) => { const t = ticked(l.item); return { text: t.text, given: t.done, known: l.known } }) } : {}),
      ...(found.clocks
        ? {
            clocks: found.clocks.flatMap((l) => {
              const m = l.item.match(/^(.*?):\s*(\d+)\s*\/\s*(\d+)\s*$/)
              if (!m) return []
              const segments = Math.max(1, Math.min(24, Number(m[3])))
              return [{ name: m[1].trim() || 'Clock', segments, filled: Math.min(segments, Number(m[2])), known: l.known }]
            }),
          }
        : {}),
      ...(type === 'event' && one('date') ? { eventDate: one('date') } : {}),
      ...(type === 'event' && /during/.test(era) ? { eventEra: 'campaign' as const } : type === 'event' && /before/.test(era) ? { eventEra: 'pre' as const } : {}),
      ...(type === 'event' && when ? { eventWhen: { year: Number(when[1]), month: Number(when[2]), day: Number(when[3]) } } : {}),
      ...(type === 'event' && when && end ? { eventEnd: { year: Number(end[1]), month: Number(end[2]), day: Number(end[3]) } } : {}),
      ...(type === 'event' && one('age') ? { eventAge: one('age') } : {}),
      ...(type === 'quest' && ['open', 'active', 'done', 'failed'].includes(quest) ? { questStatus: quest as Entity['questStatus'] } : {}),
      ...(type === 'item' && held ? { heldBy: linkName(held) ?? held } : {}),
      ...(type === 'item' && Number.isFinite(qty) && qty > 0 ? { quantity: qty } : {}),
      tags,
      fields,
      aliases: aliases.length ? aliases : undefined,
      gmTags: gmTags.length ? gmTags : undefined,
      parent: linkName(data.location) ?? linkName(data['located in']) ?? linkName(data.parent),
      // A note in a folder named after another note of its kind (Factions/The Guild/Dockhands.md) is part of it.
      partOf: [linkName(data['part of']), linkName(data.parent), ...folders].filter((x): x is string => !!x),
      status: typeof data.status === 'string' && ['alive', 'dead', 'missing', 'captured'].includes(data.status.toLowerCase()) ? (data.status.toLowerCase() as Entity['status']) : undefined,
      image: imageBlob && imageName ? { name: baseName(imageName), blob: imageBlob } : undefined,
    })
  }
  const first = pages[0]?.key.split('/')[0]
  const root = pages.length > 0 && pages.every((p) => p.key.includes('/') && p.key.split('/')[0] === first) ? first : undefined
  return { source: 'Markdown', pages, skipped, root }
}

// ---------- HTML (Kanka) ----------

/** Rough HTML to Markdown, enough for wiki text: paragraphs, headings, bold, italics, links, lists, quotes. */
export function htmlToMarkdown(html: string): string {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
  const walk = (n: Node, listDepth = 0): string => {
    if (n.nodeType === Node.TEXT_NODE) return (n.textContent ?? '').replace(/\s+/g, ' ')
    if (n.nodeType !== Node.ELEMENT_NODE) return ''
    const el = n as Element
    const kids = (depth = listDepth) => [...el.childNodes].map((c) => walk(c, depth)).join('')
    const tag = el.tagName.toLowerCase()
    switch (tag) {
      case 'br':
        return '\n'
      case 'p':
      case 'div':
      case 'section':
        return `\n\n${kids().trim()}\n\n`
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6':
        return `\n\n${'#'.repeat(Math.min(6, Number(tag[1]) + 1))} ${kids().trim()}\n\n`
      case 'strong':
      case 'b':
        return `**${kids().trim()}**`
      case 'em':
      case 'i':
        return `*${kids().trim()}*`
      case 's':
      case 'del':
        return `~~${kids().trim()}~~`
      case 'a': {
        const text = kids().trim()
        const href = el.getAttribute('href') ?? ''
        // Kanka's mentions link to the other entity; keep them as page links by name.
        if (el.getAttribute('data-id') || el.classList.contains('entity-mention') || /\/entities\/\d+/.test(href)) return `[[${text}]]`
        return /^https?:/.test(href) ? `[${text}](${href})` : text
      }
      case 'ul':
      case 'ol':
        return `\n\n${[...el.children]
          .map((li, i) => `${'  '.repeat(listDepth)}${tag === 'ol' ? `${i + 1}.` : '-'} ${walk(li, listDepth + 1).trim()}`)
          .join('\n')}\n\n`
      case 'blockquote':
        return `\n\n${kids()
          .trim()
          .split('\n')
          .map((l) => `> ${l}`)
          .join('\n')}\n\n`
      case 'img':
      case 'script':
      case 'style':
        return ''
      case 'tr':
        return `\n| ${[...el.children].map((c) => walk(c).trim()).join(' | ')} |`
      case 'table':
        return `\n\n${kids()}\n\n`
      default:
        return kids()
    }
  }
  return walk(doc.body.firstChild!)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// ---------- Kanka ----------

const KANKA_SKIP = /^(calendars?|maps?|dice_rolls|conversations|attribute_templates|tags|bookmarks|menu_links|posts|relations|images|gallery)$/i
const KANKA_TYPES: Record<string, EntityType> = {
  characters: 'npc',
  locations: 'location',
  organisations: 'faction',
  organizations: 'faction',
  families: 'faction',
  items: 'item',
  events: 'event',
  quests: 'quest',
  journals: 'lore',
  notes: 'lore',
  races: 'lore',
  creatures: 'lore',
  abilities: 'lore',
  timelines: 'event',
}

type Json = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' ? plainNewlines(v) : typeof v === 'number' ? String(v) : '')

export async function planKanka(files: Map<string, Blob>): Promise<ImportPlan> {
  const raw: { folder: string; o: Json }[] = []
  let skipped = 0
  for (const [path, blob] of files) {
    if (!/\.json$/i.test(path)) {
      if (!isImage(path)) skipped++
      continue
    }
    const parts = path.split('/')
    const folder = parts.length > 1 ? parts[parts.length - 2] : baseName(path).replace(/\.json$/i, '')
    if (KANKA_SKIP.test(folder)) continue
    try {
      const parsed = JSON.parse(await blob.text()) as unknown
      const list = Array.isArray(parsed) ? parsed : Array.isArray((parsed as Json)?.data) ? ((parsed as Json).data as unknown[]) : [parsed]
      for (const o of list) if (o && typeof o === 'object' && str((o as Json).name)) raw.push({ folder, o: o as Json })
    } catch {
      skipped++
    }
  }
  // Mentions point at Kanka's entity ids: [character:123] or [character:123|shown text].
  const names = new Map<string, string>()
  for (const { o } of raw) {
    const ent = o.entity as Json | undefined
    if (ent?.id != null) names.set(str(ent.id), str(o.name))
    if (o.entity_id != null) names.set(str(o.entity_id), str(o.name))
  }
  const pages = raw.map(({ folder, o }, i) => {
    const ent = (o.entity as Json | undefined) ?? {}
    const entry = str(o.entry) || str(ent.entry)
    const body = htmlToMarkdown(
      entry.replace(/\[(\w+):(\d+)(?:\|([^\]]+))?\]/g, (_m, _t, id: string, text?: string) => {
        const name = names.get(id)
        return name ? (text && text !== name ? `[[${name}|${text}]]` : `[[${name}]]`) : (text ?? '')
      }),
    )
    const tags = ((ent.tags ?? o.tags ?? []) as unknown[]).map((t) => str(typeof t === 'string' ? t : (t as Json)?.name)).filter(Boolean)
    const fields = [
      ['Kind', o.type],
      ['Title', o.title],
      ['Age', o.age],
      ['Gender', o.sex ?? o.gender],
      ['Pronouns', o.pronouns],
    ]
      .filter(([, v]) => str(v).trim())
      .map(([k, v]) => ({ key: k as string, value: str(v) }))
    const parentId = str(o.parent_location_id) || str(o.location_id) || str(o.parent_id)
    const parentFolder = o.parent_location_id != null || o.location_id != null ? 'locations' : folder
    // Kanka names a parent of the same kind as parent_id, or after the kind: organisation_id, quest_id, note_id…
    const own = str(o.parent_id) || str(o[`${folder.toLowerCase().replace(/ies$/, 'y').replace(/s$/, '')}_id`])
    const type = KANKA_TYPES[folder.toLowerCase()] ?? guessType(folder)
    return {
      // Something without an id of its own still gets a key of its own.
      key: `${folder}:${str(o.id) || `#${i}`}`,
      name: str(o.name).trim(),
      type,
      summary: '',
      body,
      tags,
      fields,
      parent: parentId ? `${parentFolder}:${parentId}` : undefined,
      partOf: own ? [`${folder}:${own}`] : undefined,
      status: o.is_dead === true || o.is_dead === 1 ? ('dead' as const) : undefined,
    }
  })
  return { source: 'Kanka', pages, skipped }
}

// ---------- Foundry's secret passages ----------

/**
 * What Foundry shows only to the GM inside its text: a secret passage (<section class="secret">), and in
 * Pathfinder 2e any piece marked for someone's eyes only (data-visibility="gm", "owner" or "none").
 */
const FOUNDRY_SECRET = '.secret, [data-visibility]:not([data-visibility="all"])'
const HELD = '\uE001'

/**
 * Foundry's HTML as Markdown, with its secret passages as GM-only ones and everything around them the
 * page's own text. For a whole world (src/foundry/foundry.ts) and for one character sheet (src/sheets/parse.ts).
 */
export function foundryHtmlToMarkdown(html: string) {
  const doc = new DOMParser().parseFromString(`<div>${html.replaceAll(HELD, '')}</div>`, 'text/html')
  const secrets: string[] = []
  for (const s of doc.body.querySelectorAll(FOUNDRY_SECRET)) {
    // (one inside another goes with it)
    if (s.parentElement?.closest(FOUNDRY_SECRET)) continue
    secrets.push(htmlToMarkdown(s.innerHTML))
    s.replaceWith(doc.createTextNode(`${HELD}${secrets.length - 1}${HELD}`))
  }
  return htmlToMarkdown(doc.body.firstElementChild?.innerHTML ?? '')
    .replace(/\uE001(\d+)\uE001/g, (_m, i: string) => (secrets[Number(i)] ? `\n\n${gmOnly(secrets[Number(i)])}\n\n` : ''))
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// ---------- World Anvil ----------

/**
 * World Anvil's secret passages: [spoiler], [gm], and [sec:…] (only for some subscribers there).
 * Each becomes GM only.
 */
const WA_SECRET = /(\[\/?(?:spoiler|gm|sec)(?![\w-])[^\]]*\])/i

/** World Anvil's BBCode to Markdown: headings, bold, links, lists, quotes; mentions become [[links]], secrets GM-only. */
export function bbcodeToMarkdown(text: string): string {
  // Secrets are found from the tags as written, and each part is converted on its own, so nothing in
  // the conversion can move text out of a secret. A secret inside another is part of it, a closing tag
  // with nothing open is dropped, and a secret never closed keeps the rest of the text secret.
  let out = ''
  let secret = ''
  let depth = 0
  const keep = () => {
    if (secret.trim()) out += `\n${gmOnly(bbcodePart(secret).trim())}\n`
    secret = ''
  }
  for (const [i, part] of plainNewlines(text).split(WA_SECRET).entries()) {
    if (i % 2 === 0) {
      if (depth) secret += part
      else out += bbcodePart(part)
    } else if (part[1] !== '/') depth++
    else if (depth && !--depth) keep()
  }
  keep()
  return out
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function bbcodePart(text: string): string {
  // Mentions become links, held aside as placeholders so the tag clean-up at the end can't touch them.
  const links: string[] = []
  return text
    .replace(MARKS, '')
    .replace(/@\[([^\]]+)\]\([^)]*\)/g, (_m, name: string) => `${MARK}${links.push(name) - 1}${MARK}`)
    .replace(/\[h(\d)\]([\s\S]*?)\[\/h\d\]/gi, (_m, n: string, t: string) => `\n\n${'#'.repeat(Math.min(6, Number(n) + 1))} ${t.trim()}\n\n`)
    .replace(/\[b\]([\s\S]*?)\[\/b\]/gi, '**$1**')
    .replace(/\[i\]([\s\S]*?)\[\/i\]/gi, '*$1*')
    .replace(/\[s\]([\s\S]*?)\[\/s\]/gi, '~~$1~~')
    .replace(/\[u\]([\s\S]*?)\[\/u\]/gi, '$1')
    .replace(/\[url=([^\]]+)\]([\s\S]*?)\[\/url\]/gi, '[$2]($1)')
    .replace(/\[url\]([\s\S]*?)\[\/url\]/gi, '$1')
    .replace(/\[img[^\]]*\][\s\S]*?\[\/img\]/gi, '')
    .replace(/\[(?:quote|aloud)[^\]]*\]([\s\S]*?)\[\/(?:quote|aloud)\]/gi, (_m, t: string) => `\n\n${t.trim().split('\n').map((l) => `> ${l}`).join('\n')}\n\n`)
    .replace(/\[secret:[^\]]*\]/gi, '')
    .replace(/\[li\]([\s\S]*?)(?:\[\/li\]|(?=\[li\])|(?=\[\/[uo]l\]))/gi, (_m, t: string) => `\n- ${t.trim()}`)
    .replace(/\[\/?(?:ul|ol|list)\]/gi, '\n')
    .replace(/\[br\]/gi, '\n')
    .replace(/\[\/?p\]/gi, '\n\n')
    .replace(/\[\/?[a-z][\w-]*(?:[:=][^\]]*)?\]/gi, '')
    .replace(/\uE000(\d+)\uE000/g, (_m, i: string) => `[[${links[Number(i)]}]]`)
}

const WA_FIELDS: [string, string][] = [
  ['firstname', 'First name'],
  ['lastname', 'Last name'],
  ['nickname', 'Nickname'],
  ['honorific', 'Honorific'],
  ['gender', 'Gender'],
  ['age', 'Age'],
  ['dob', 'Born'],
  ['dod', 'Died'],
  ['height', 'Height'],
  ['weight', 'Weight'],
  ['eyes', 'Eyes'],
  ['hair', 'Hair'],
  ['skin', 'Skin'],
  ['motto', 'Motto'],
  ['population', 'Population'],
  ['government', 'Government'],
]
const WA_BODY = ['content', 'sidebarcontent', 'sidepanelcontenttop', 'sidepanelcontent', 'fullfooter', 'footnotes']

export async function planWorldAnvil(files: Map<string, Blob>): Promise<ImportPlan> {
  const pages: ImportedPage[] = []
  let skipped = 0
  for (const [path, blob] of files) {
    if (!/\.json$/i.test(path)) {
      if (!isImage(path)) skipped++
      continue
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(await blob.text())
    } catch {
      skipped++
      continue
    }
    const list = Array.isArray(parsed) ? parsed : [parsed]
    for (const [index, item] of list.entries()) {
      const o = item as Json
      const title = str(o?.title) || str(o?.name)
      if (!title || !WA_BODY.some((k) => str(o[k]))) {
        skipped++
        continue
      }
      const template = str(o.templateType) || str(o.template) || str(o.entityClass) || str((o.category as Json | undefined)?.title)
      const body = WA_BODY.map((k) => str(o[k]))
        .filter(Boolean)
        .map(bbcodeToMarkdown)
        .join('\n\n')
      const tags = str(o.tags)
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
      pages.push({
        // Something without an id of its own still gets a key of its own.
        key: str(o.id) || `${path}#${index}`,
        name: title.trim(),
        type: guessType(template, ...path.split('/').slice(0, -1).reverse()),
        partOf: path.split('/').slice(0, -1).reverse(),
        // The summary and details are plain text that players see once the page is shown to them, so
        // a secret in the summary is left out, and a detail with a secret in it is GM only.
        summary: stripSecrets(bbcodeToMarkdown(str(o.excerpt))).replace(/\s+/g, ' ').trim().slice(0, 300),
        body,
        tags,
        fields: WA_FIELDS.filter(([k]) => str(o[k]).trim()).map(([k, label]) => {
          const value = str(o[k])
          const open = value.replace(new RegExp(WA_SECRET.source, 'gi'), '')
          return open === value ? { key: label, value: bbcodeToMarkdown(value) } : { key: label, value: bbcodeToMarkdown(open), gm: true }
        }),
      })
    }
  }
  return { source: 'World Anvil', pages, skipped }
}

export function planImport(source: ImportSource, files: Map<string, Blob>): Promise<ImportPlan> {
  if (source === 'foundry') return import('./foundry/foundry').then((m) => m.planFoundry(files))
  return source === 'kanka' ? planKanka(files) : source === 'worldanvil' ? planWorldAnvil(files) : planMarkdown(files)
}

// ---------- applying ----------

/** Adds the planned pages (and maps) to a world, all GM only. Returns how many pages were added; `counts.maps` says how many maps, `counts.pictures` how many pictures from other websites came in as links (src/heldPictures.ts), and `counts.made` what exactly, so it can be taken back (src/lastImport.ts). */
export async function applyImport(worldId: string, plan: ImportPlan, skipExisting: boolean, counts?: { maps: number; pictures?: number; made?: ImportMade }) {
  const made: ImportMade = { at: Date.now(), pages: [], maps: [], assets: [] }
  const existing = await db.entities.where({ worldId }).toArray()
  const ages = (await db.worlds.get(worldId))?.ages ?? []
  const taken = new Set(existing.map((e) => e.name.trim().toLowerCase()))
  const pages = skipExisting ? plan.pages.filter((p) => !taken.has(p.name.toLowerCase())) : plan.pages
  // Every page gets an id of its own, even when two share a key (a link to that key finds the first).
  const ids = pages.map(() => newId())
  const idByKey = new Map<string, string>()
  // Templates aren't pages: nothing imported sits in or under one (a folder called "Quest" isn't the Quest template).
  const idByName = new Map(existing.filter((e) => !e.template).map((e) => [e.name.trim().toLowerCase(), e.id]))
  pages.forEach((p, i) => {
    if (!idByKey.has(p.key)) idByKey.set(p.key, ids[i])
    if (!idByName.has(p.name.toLowerCase())) idByName.set(p.name.toLowerCase(), ids[i])
  })
  const find = (ref: string) => idByKey.get(ref) ?? idByName.get(ref.toLowerCase())
  const kindOf = new Map<string, Pick<Entity, 'type' | 'customType' | 'name'>>(existing.map((e) => [e.id, e]))
  pages.forEach((p, i) => kindOf.set(ids[i], { type: p.type, name: p.name || 'Untitled' }))
  const now = Date.now()
  // Maps whose picture came too (Foundry's scenes), measured first: nothing outside the database can wait inside its transaction.
  const takenMaps = new Set((await db.maps.where({ worldId }).toArray()).map((m) => m.name.trim().toLowerCase()))
  const maps: { m: ImportedMap; image: { name: string; blob: Blob }; width: number; height: number }[] = []
  for (const m of plan.maps ?? []) {
    if (!m.image || (skipExisting && takenMaps.has(m.name.trim().toLowerCase()))) continue
    const size = await imageSize(m.image.blob).catch(() => undefined)
    if (size?.width && size.height) maps.push({ m, image: m.image, ...size })
  }
  // A pin's page: the one brought in with it, or (when that was skipped for its name) the one already here.
  const pinPage = (key: string | undefined) => {
    if (!key) return undefined
    const page = plan.pages.find((p) => p.key === key)
    return idByKey.get(key) ?? (page ? idByName.get(page.name.toLowerCase()) : undefined)
  }
  // Pictures and pages go in together, so if anything fails (a full device, say) nothing is left half done.
  return db.transaction('rw', [db.entities, db.assets, db.worlds, db.maps, db.pins], async () => {
    const rows: Entity[] = []
    for (const [i, p] of pages.entries()) {
      const e = blankEntity(worldId, p.type, p.name || 'Untitled')
      e.id = ids[i]
      fillFrom(e, p, ages)
      if (p.type === 'event') e.eventOrder = now + i
      // Part of a page of its own kind if one is named (or is its folder), else in the place it names.
      const kin = (p.partOf ?? []).map(find).find((id) => id && id !== e.id && sameKind(kindOf.get(id)!, p))
      const place = p.parent ? find(p.parent) : undefined
      if (kin) e.parentId = kin
      else if (place && place !== e.id && canHold(kindOf.get(place)!, p)) e.parentId = place
      // A place it names that it can't also sit in (or a page it can't sit under) is kept as a detail, so nothing is lost.
      if (place && place !== e.id && place !== e.parentId && !e.fields.some((f) => /^located in$/i.test(f.key)))
        e.fields = [...e.fields, { key: isPlace(kindOf.get(place)!) ? 'Located in' : 'Part of', value: kindOf.get(place)!.name }]
      if (p.image) made.assets.push((e.imageId = await saveFileAsAsset(worldId, p.image.blob, p.image.name, [p.name])))
      rows.push(e)
    }
    // Who carries an item: the party's stash, or a character (once every page has its id).
    pages.forEach((p, i) => {
      if (!p.heldBy) return
      const holder = /^party$/i.test(p.heldBy) ? 'party' : find(p.heldBy)
      if (holder && holder !== rows[i].id) rows[i].heldBy = holder
    })
    // Two pages naming each other (or a longer circle) would loop: the first of the circle comes out of it.
    const byId = new Map([...existing, ...rows].map((x) => [x.id, x]))
    for (const r of rows) if (r.parentId && above(r, byId).some((x) => x.parentId === r.id)) r.parentId = undefined
    await db.entities.bulkAdd(rows)
    if (counts) counts.pictures = heldInAll(rows)
    for (const { m, image, width, height } of maps) {
      const mapId = newId()
      const imageId = await saveFileAsAsset(worldId, image.blob, image.name, ['map'])
      made.assets.push(imageId)
      const g = m.grid
      const grid =
        g && g.across > 0 && g.across * width >= 8
          ? { size: Math.round(g.across * width * 100) / 100, x: Math.round(g.left * width * 10) / 10, y: Math.round(g.top * height * 10) / 10, lines: false, ...(g.feet ? { feet: g.feet } : {}) }
          : undefined
      await db.maps.add({ id: mapId, worldId, name: m.name || 'Untitled map', imageId, width, height, visibility: 'gm', ...(grid ? { grid } : {}), createdAt: now })
      await db.pins.bulkAdd(
        m.pins.map((p) => {
          const entityId = pinPage(p.page)
          // Pins stand in map points: [up from the bottom, across from the left].
          return { id: newId(), worldId, mapId, label: p.label, kind: 'point' as const, position: [height * (1 - p.down), width * p.across] as [number, number], color: PIN_COLOURS[0], visibility: 'gm' as const, note: '', ...(entityId ? { entityId } : {}) }
        }),
      )
      made.maps.push([mapId, await mapSum(mapId)])
    }
    if (counts) {
      made.pages = rows.map((r) => [r.id, r.updatedAt])
      made.points = await importPoints(made, [...existing, ...rows])
      Object.assign(counts, { maps: maps.length, made })
    }
    // Notes remember their pages, so "Update from Obsidian" can refresh them later.
    if (plan.source === 'Markdown' && rows.length) await rememberNotes(worldId, pages.map((p, i) => [rows[i], p] as const), plan)
    // (what is changed from here on is changed since the import)
    made.at = Date.now()
    return rows.length
  })
}

/** What an imported page takes from its note (everything but where it sits, who holds it and its picture). */
function fillFrom(e: Entity, p: ImportedPage, ages: { id: string; name: string }[]) {
  // Pictures this page shows already stay pictures when its note is read again.
  const had = [e.summary, e.body, e.gmNotes].join('\n\n')
  e.name = p.name || e.name || 'Untitled'
  e.summary = p.summary
  e.body = p.body
  e.tags = [...new Set(p.tags)]
  e.fields = p.fields
  e.aliases = p.aliases ? [...new Set(p.aliases)] : undefined
  e.gmTags = p.gmTags ? [...new Set(p.gmTags)] : undefined
  if (p.status) e.status = p.status
  if (p.entries) e.entries = p.entries
  if (p.table) Object.assign(e, p.table)
  if (p.objectives) e.objectives = p.objectives.map((o) => ({ id: newId(), ...o }))
  if (p.rewards) e.rewards = p.rewards.map((r) => ({ id: newId(), ...r }))
  if (p.clocks?.length) e.clocks = p.clocks.map((c) => ({ id: newId(), ...c }))
  if (p.questStatus) e.questStatus = p.questStatus
  if (p.eventDate) e.eventDate = p.eventDate
  if (p.eventEra) e.eventEra = p.eventEra
  if (p.eventWhen) e.eventWhen = p.eventWhen
  if (p.eventWhen && p.eventEnd) e.eventEnd = p.eventEnd
  const age = p.eventAge && ages.find((a) => a.name.trim().toLowerCase() === p.eventAge!.toLowerCase())
  if (age) e.eventAge = age.id
  if (p.quantity) e.quantity = p.quantity
  if (!e.aliases) delete e.aliases
  if (!e.gmTags) delete e.gmTags
  // Someone else's text: its pictures from other websites come in as links (LEAKS-10, src/heldPictures.ts).
  Object.assign(e, eachText(e, (t) => holdPictures(t, had)))
}

// ---------- "Update from Obsidian" ----------

/** A short fingerprint of some text (FNV-1a), to tell whether a note or a page changed. */
function fingerprint(text: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}

/** A note as read (its picture by name only). */
const noteSum = (p: ImportedPage) => fingerprint(JSON.stringify({ ...p, key: undefined, partOf: undefined, image: p.image?.name }))

/** What of a page an update could change: if this is as it was imported, nobody has edited it here. */
const pageSum = (page: Entity) => {
  // (showing its held pictures isn't an edit: src/heldPictures.ts)
  const e = eachText(page, holdPictures)
  return fingerprint(
    JSON.stringify([e.name, e.summary, e.body, e.tags, e.fields, e.aliases ?? [], e.gmTags ?? [], e.entries ?? [], e.tableDie ?? '', !!e.tableOnce, !!e.playersRoll, (e.objectives ?? []).map((o) => [o.text, o.done]), (e.rewards ?? []).map((r) => [r.text, r.given]), e.status ?? '', e.questStatus ?? '', e.eventDate ?? '', e.quantity ?? 0]),
  )
}

/**
 * A note's place in the vault, the same whether the vault was picked as a folder ("Vault/NPCs/Ada.md")
 * or as a .zip of it ("NPCs/Ada.md"): the folder every note shares is left off.
 */
function notePaths(plan: ImportPlan) {
  const cut = plan.root ? plan.root.length + 1 : 0
  return new Map(plan.pages.map((p) => [p, p.key.replace(/\\/g, '/').slice(p.key.startsWith(`${plan.root}/`) ? cut : 0).toLowerCase()]))
}

/** Keeps which note each page came from, with the GM screen (never sent to players). */
async function rememberNotes(worldId: string, pairs: (readonly [Entity, ImportedPage])[], plan: ImportPlan) {
  const paths = notePaths(plan)
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const from = { ...(w.gmScreen?.fromNotes ?? {}) }
      for (const [e, p] of pairs) from[e.id] = { file: paths.get(p) ?? p.key, note: noteSum(p), page: pageSum(e) }
      w.gmScreen = { pages: [], rolls: [], ...w.gmScreen, fromNotes: from }
      w.updatedAt = Date.now()
    })
}

/** What picking the vault again would do (see updateFromNotes). */
export interface NotesUpdate {
  /** Pages whose note changed, and that nobody edited here: refreshed. */
  refresh: { id: string; name: string; page: ImportedPage }[]
  /** Pages edited here since (or that didn't come from a note) whose note is different: only if the GM says so. */
  ask: { id: string; name: string; page: ImportedPage; why: 'edited' | 'not from a note' }[]
  /** Notes with no page yet: they come in GM only. */
  added: ImportedPage[]
  /** Notes that haven't changed. */
  same: number
  plan: ImportPlan
}

/**
 * "Update from Obsidian": the vault picked again, set against the pages it made. A page whose note
 * changed is refreshed if nobody edited it here; one edited here (or one with the same name that
 * didn't come from a note) is listed, to replace only if the GM ticks it. New notes come in GM only.
 * Nothing is deleted: a page whose note is gone stays.
 */
export async function planNotesUpdate(worldId: string, plan: ImportPlan): Promise<NotesUpdate> {
  const world = await db.worlds.get(worldId)
  const pages = (await db.entities.where({ worldId }).toArray()).filter((e) => !e.template && !isStoryPage(e))
  const byId = new Map(pages.map((e) => [e.id, e]))
  const from = world?.gmScreen?.fromNotes ?? {}
  const byFile = new Map(Object.entries(from).filter(([id]) => byId.has(id)).map(([id, r]) => [r.file, { id, ...r }]))
  const byName = new Map(pages.map((e) => [e.name.trim().toLowerCase(), e]))
  const paths = notePaths(plan)
  const out: NotesUpdate = { refresh: [], ask: [], added: [], same: 0, plan }
  for (const p of plan.pages) {
    const known = byFile.get(paths.get(p)!)
    if (known) {
      const e = byId.get(known.id)!
      if (noteSum(p) === known.note) out.same++
      else if (pageSum(e) === known.page) out.refresh.push({ id: e.id, name: e.name, page: p })
      else out.ask.push({ id: e.id, name: e.name, page: p, why: 'edited' })
      continue
    }
    const named = byName.get(p.name.trim().toLowerCase())
    if (named && !from[named.id]) out.ask.push({ id: named.id, name: named.name, page: p, why: 'not from a note' })
    else if (!named) out.added.push(p)
    else out.same++
  }
  return out
}

/** Carries out an update: the refreshed pages, the ones the GM ticked, and the new notes. Returns how many of each, and what the new notes made. */
export async function updateFromNotes(worldId: string, u: NotesUpdate, replace: Set<string>) {
  const ages = (await db.worlds.get(worldId))?.ages ?? []
  const chosen = [...u.refresh, ...u.ask.filter((a) => replace.has(a.id))]
  const pairs: (readonly [Entity, ImportedPage])[] = []
  await db.transaction('rw', [db.entities, db.assets, db.worlds], async () => {
    for (const c of chosen) {
      const e = await db.entities.get(c.id)
      if (!e) continue
      // Where it sits, kept as a detail at import ("Located in"), stays.
      const placed = e.fields.filter((f) => /^(located in|part of)$/i.test(f.key.trim()) && !c.page.fields.some((x) => x.key.toLowerCase() === f.key.toLowerCase()))
      fillFrom(e, c.page, ages)
      e.fields = [...e.fields, ...placed]
      // A picture comes in only if the page has none yet, so updating never makes copies.
      if (c.page.image && !e.imageId) e.imageId = await saveFileAsAsset(worldId, c.page.image.blob, c.page.image.name, [e.name])
      e.updatedAt = Date.now()
      await db.entities.put(e)
      pairs.push([e, c.page] as const)
    }
    if (pairs.length) await rememberNotes(worldId, pairs, u.plan)
  })
  const counts: { maps: number; made?: ImportMade } = { maps: 0 }
  const added = u.added.length ? await applyImport(worldId, { ...u.plan, pages: u.added }, true, counts) : 0
  return { updated: pairs.length, added, made: counts.made }
}

// ---------- export ----------

const oneLine = (s: string) => s.replace(/\s*\n\s*/g, ' ').trim()
const safeFile = (s: string) => s.replace(/[\\/:*?"<>|#^[\]]+/g, '-').trim() || 'Untitled'

/** Every page as a Markdown file, in a folder per type, zipped, ready for Obsidian. True once saved (false when the app's save box was closed). */
export async function exportMarkdown(worldId: string, opts: { only?: (e: Entity) => boolean; name?: string } = {}): Promise<boolean> {
  const world = await db.worlds.get(worldId)
  if (!world) return false
  const entities = (await db.entities.where({ worldId }).toArray()).filter((e) => !e.template && (!opts.only || opts.only(e)))
  const byId = new Map(entities.map((e) => [e.id, e]))
  const files: Record<string, Uint8Array> = {}
  const used = new Set<string>()
  for (const e of entities) {
    const folder = safeFile(typeLabel(e, world).many)
    let file = `${folder}/${safeFile(e.name)}.md`
    for (let n = 2; used.has(file.toLowerCase()); n++) file = `${folder}/${safeFile(e.name)} ${n}.md`
    used.add(file.toLowerCase())
    const fm: string[] = [`type: ${JSON.stringify(typeLabel(e, world).one)}`, `visibility: ${e.visibility === 'players' ? 'revealed' : 'gm only'}`]
    if (e.summary) fm.push(`summary: ${JSON.stringify(e.summary)}`)
    if (e.tags.length) fm.push(`tags: [${e.tags.map((t) => JSON.stringify(t)).join(', ')}]`)
    if (e.aliases?.length) fm.push(`aliases: [${e.aliases.map((t) => JSON.stringify(t)).join(', ')}]`)
    if (e.gmTags?.length) fm.push(`${GM_TAGS_KEY}: [${e.gmTags.map((t) => JSON.stringify(t)).join(', ')}]`)
    if (e.status) fm.push(`status: ${e.status}`)
    // An event's date, a quest's status and who carries an item, read back in by planMarkdown (KIND_KEYS).
    if (e.type === 'event') {
      if (e.eventDate) fm.push(`date: ${JSON.stringify(e.eventDate)}`)
      if (e.eventWhen) fm.push(`calendar date: ${e.eventWhen.year}-${e.eventWhen.month}-${e.eventWhen.day}`)
      if (e.eventWhen && e.eventEnd) fm.push(`calendar end: ${e.eventEnd.year}-${e.eventEnd.month}-${e.eventEnd.day}`)
      fm.push(`era: ${e.eventEra === 'campaign' ? 'during the campaign' : 'before the campaign'}`)
      const age = e.eventEra !== 'campaign' && world.ages?.find((a) => a.id === e.eventAge)
      if (age) fm.push(`age: ${JSON.stringify(age.name)}`)
    }
    if (e.type === 'quest' && e.questStatus) fm.push(`quest status: ${e.questStatus}`)
    if (e.type === 'table') {
      if (e.tableDie) fm.push(`roll with: ${JSON.stringify(e.tableDie)}`)
      if (e.tableOnce) fm.push('each line once: yes')
      if (e.playersRoll) fm.push('players can roll: yes')
    }
    if (e.type === 'item') {
      const holder = e.heldBy === 'party' ? 'party' : e.heldBy && byId.get(e.heldBy) ? `[[${byId.get(e.heldBy)!.name}]]` : ''
      if (holder) fm.push(`held by: ${JSON.stringify(holder)}`)
      if (e.quantity && e.quantity !== 1) fm.push(`quantity: ${e.quantity}`)
    }
    const parent = e.parentId && byId.get(e.parentId)
    // A page of its own kind it's part of goes back in as "part of"; a place as "location".
    if (parent) fm.push(`${isPartOf(parent, e) ? 'part of' : 'location'}: ${JSON.stringify(`[[${parent.name}]]`)}`)
    // GM-only details keep their mark, so importing this back in never shows them to players.
    for (const f of e.fields)
      if (f.key.trim() && !/^(type|tags|summary|status|location|visibility)$/i.test(f.key.trim()))
        fm.push(`${f.gm ? GM_PREFIX : ''}${f.key.trim().replace(/[:\n]/g, ' ')}: ${JSON.stringify(f.value)}`)
    let image = ''
    const asset = e.imageId ? await db.assets.get(e.imageId) : undefined
    if (asset) {
      const name = `${e.id.slice(0, 8)}-${safeFile(asset.name)}`
      files[`images/${name}`] = new Uint8Array(await asset.blob.arrayBuffer())
      image = `![[${name}]]\n\n`
    }
    // Pictures in the text go into the zip too, as Obsidian-style embeds.
    let body = e.body
    for (const m of e.body.matchAll(/!\[[^\]]*\]\(asset:([0-9a-fA-F-]{36})\)/g)) {
      const pic = await db.assets.get(m[1])
      if (!pic) continue
      const name = `${pic.id.slice(0, 8)}-${safeFile(pic.name)}`
      files[`images/${name}`] = new Uint8Array(await pic.blob.arrayBuffer())
      body = body.replace(m[0], `![[${name}]]`)
    }
    const parts = [`---\n${fm.join('\n')}\n---\n`, image, body]
    // A table's lines, a quest's steps and rewards, and clocks, as lists import reads back (takeLists).
    // The ones players don't know yet go under a "(GM only)" heading and come back GM only.
    const list = (name: ListName, items: { line: string; known?: boolean }[]) => {
      for (const known of [true, false]) {
        const these = items.filter((x) => !!x.known === known)
        if (these.length) parts.push(`\n\n## ${LISTS[name]}${known ? '' : GM_LIST}\n\n${these.map((x) => `- ${x.line}`).join('\n')}`)
      }
    }
    if (e.type === 'table') list('lines', (e.entries ?? []).filter((x) => x.trim()).map((line) => ({ line: line.trim(), known: true })))
    if (e.type === 'quest') {
      list('steps', (e.objectives ?? []).map((o) => ({ line: `[${o.done ? 'x' : ' '}] ${oneLine(o.text)}`, known: o.known })))
      list('rewards', (e.rewards ?? []).map((r) => ({ line: `[${r.given ? 'x' : ' '}] ${oneLine(r.text)}`, known: r.known })))
    }
    list('clocks', (e.clocks ?? []).map((c) => ({ line: `${oneLine(c.name)}: ${c.filled}/${c.segments}`, known: c.known })))
    if (e.playerBody) parts.push(`\n\n## In the player’s words\n\n${e.playerBody}`)
    const rels = (e.relations ?? []).filter((r) => byId.has(r.to))
    if (rels.length) parts.push(`\n\n## Relationships\n\n${rels.map((r) => `- ${r.kind} [[${byId.get(r.to)!.name}]]${r.note ? ` (${r.note})` : ''}`).join('\n')}`)
    // Inside a :::gm block, so importing the export back in never turns GM notes into page text players can see.
    if (e.gmNotes) parts.push(`\n\n## GM notes\n\n${gmOnly(e.gmNotes)}`)
    files[file] = strToU8(parts.join(''))
  }
  const zip = zipSync(files, { level: 6 })
  return await saveFile(new Blob([zip as BlobPart], { type: 'application/zip' }), `${safeFile(world.name)}-${opts.name ?? 'markdown'}.zip`)
}
