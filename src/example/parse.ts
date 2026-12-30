import { parse as parseYaml, YAMLParseError } from 'yaml'
import type { CalDate, EntityType, LifeStatus, SheetField, WorldCalendar } from '../db.ts'
import { readArms } from '../arms/model.ts'
import { KIT_SURPRISES, type ExAge, type ExampleContent, type ExFoe, type ExKind, type ExKit, type ExPage, type ExScene, type ExSession, type ExWorld, type KitSurprise } from './types.ts'

/**
 * Reads an example world written as Markdown files (see docs/EDITING.md):
 *
 *   world.md            the world itself: name, calendar, history ages, sheets, safety tools
 *   sessions/*.md       one file per session
 *   boards/*.md         old corkboards: retired, so skipped (with a warning) rather than refused
 *   anything else .md   one page each, named by its key (people/varra.md is the page "varra")
 *
 * Each file opens with settings between two "---" lines, then the text. Lines like "== GM notes =="
 * start the other parts of the text. Everything is checked, and each problem names the file and
 * line, so a mistake shows up when the app is built rather than when someone opens the example.
 * Shared by the app, the build check in vite.config.ts and scripts/check-world.mjs, so it uses no
 * browser or Node features.
 */

export interface Problem {
  file: string
  line?: number
  message: string
  /** Errors stop the build; warnings are worth a look but nothing breaks. */
  level: 'error' | 'warning'
}

// Written as records so TypeScript complains if the app gains a value these don't list.
const TYPES = Object.keys({
  location: 1, npc: 1, pc: 1, faction: 1, item: 1, event: 1, quest: 1, shop: 1, deity: 1, lore: 1, table: 1, custom: 1,
} satisfies Record<EntityType, 1>)
/** Kinds that live in the app as a page of type 'custom': a story, its chapters, and the ready-made Beast and Family. */
const KINDS = Object.keys({ story: 1, chapter: 1, beast: 1, family: 1 } satisfies Record<ExKind, 1>) as ExKind[]
/** The kinds that can have a sheet in world.md beside the app's own types (a story has none). */
const SHEET_TYPES = [...TYPES, 'beast', 'family']
const ALL_TYPES = [...TYPES, ...KINDS]
const STATUS = Object.keys({ alive: 1, dead: 1, missing: 1, captured: 1 } satisfies Record<LifeStatus, 1>)
const QUEST = Object.keys({ open: 1, active: 1, done: 1, failed: 1, dropped: 1 } satisfies Record<NonNullable<ExPage['questStatus']>, 1>)
/** Loose threads were a kind of their own until they became quests; a file written then still reads, as a quest at the same stage. */
const THREAD_STAGE: Record<string, NonNullable<ExPage['questStatus']>> = { open: 'open', active: 'active', resolved: 'done', dropped: 'dropped' }
const URGENCY = Object.keys({ low: 1, normal: 1, high: 1 } satisfies Record<NonNullable<ExPage['threadUrgency']>, 1>)
const SIDES: readonly ExFoe['side'][] = ['pc', 'ally', 'foe']
const ART = ['sil', 'crest', 'holy', 'item', 'handout', 'cover']

const PAGE_SETTINGS = [
  'type', 'name', 'players', 'summary', 'parent', 'aliases', 'tags', 'gmTags', 'image', 'status', 'statusKnown', 'age', 'when', 'until', 'date', 'order',
  'questStatus', 'threadStatus', 'threadUrgency', 'raisedIn', 'tiedOffIn', 'heldBy', 'quantity', 'template', 'fields', 'gmFields', 'relations', 'clocks', 'arms',
  'shopOpen', 'hooks', 'gmHooks', 'steps', 'gmSteps', 'rewards', 'gmRewards', 'session',
]
const SESSION_SETTINGS = ['number', 'title', 'players', 'worldDate', 'pages', 'encounters', 'lectern']
const WORLD_SETTINGS = ['version', 'name', 'system', 'color', 'cover', 'campaign', 'calendar', 'ages', 'sheets', 'safety', 'partyCoin', 'kit']
/** The kinds of detail a sheet in world.md can ask for (the app's own names for them: SheetField in src/db.ts). */
const SHEET_KINDS = Object.keys({
  number: 1, track: 1, ticks: 1, text: 1, long: 1, link: 1, date: 1, pick: 1, check: 1, heading: 1,
} satisfies Record<SheetField['kind'], 1>) as SheetField['kind'][]

/** One file split into its settings, its main text and its "== Name ==" parts. */
interface Split {
  settings: Record<string, unknown>
  text: string
  parts: Map<string, string>
  /** The line each setting starts on (and each part's text, as "text <part>"), for pointing at mistakes. */
  lines: Map<string, number>
}

/** Reports a mistake at a setting (by name) or at a line (by number). */
type Report = (message: string, setting?: string | number, level?: Problem['level']) => void

/** What the checker needs from a map (src/example/maps): the page keys its place and pins point at. */
export interface MapRefs {
  key: string
  name: string
  location?: string
  pins: { page: string; map?: string; from?: string; until?: string; then?: { from: string }[] }[]
  /** Its tokens (a battle map ready to play): whose they are, and the name players see under one with no page. */
  tokens?: { page?: string; name?: string; side: string }[]
  partyView?: boolean
}

/**
 * Reads and checks the files. `maps` are the example's maps, which live in code but point at pages
 * by key, so renaming a page file is caught there too.
 */
export function parseExampleFiles(files: Record<string, string>, maps: MapRefs[] = []): { content: ExampleContent; problems: Problem[]; version: number } {
  const problems: Problem[] = []
  const pages: (ExPage & { file: string })[] = []
  const sessions: (ExSession & { file: string })[] = []
  let world: ExWorld | undefined
  let version = 1
  // Pages that couldn't be read: their own mistake is reported, so references to them aren't.
  const unreadable = new Set<string>()

  const paths = Object.keys(files).sort()
  // The world goes first: dates on pages are read with its calendar.
  const worldPath = paths.find((p) => p === 'world.md')
  if (!worldPath) problems.push({ file: 'world.md', message: 'The world file is missing.', level: 'error' })
  const months = (() => {
    if (!worldPath) return []
    const split = splitFile(worldPath, files[worldPath], problems)
    if (!split) return []
    const report = reporter(worldPath, split, problems)
    const read = readWorld(split, report)
    world = read.world
    version = read.version
    return world?.calendar.months.map((m) => m.name) ?? []
  })()

  for (const file of paths) {
    if (file === worldPath || /(^|\/)readme\.md$/i.test(file) || !file.endsWith('.md')) continue
    const key = file.replace(/^.*\//, '').replace(/\.md$/, '')
    // Corkboards are retired: an old board file is skipped, not a mistake, so it never stops the build.
    if (file.startsWith('boards/')) {
      problems.push({ file, message: 'Corkboards are retired, so this file is skipped. Copy what matters into a page (a quest or lore page), then delete the file.', level: 'warning' })
      continue
    }
    const split = splitFile(file, files[file], problems)
    const isPage = !file.startsWith('sessions/')
    if (!split) {
      if (isPage) unreadable.add(key)
      continue
    }
    const report = reporter(file, split, problems)
    if (file.startsWith('sessions/')) {
      const s = readSession(split, report, months)
      if (s) sessions.push({ ...s, file })
    } else {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(key))
        report(`The file name "${key}.md" can only use small letters, numbers and dashes (it becomes the page's key).`)
      const p = readPage(key, split, report, months)
      if (p) pages.push({ ...p, file })
      else unreadable.add(key)
    }
  }

  applySheets(pages, world, problems)
  checkReferences(pages, sessions, world, problems, unreadable, maps)
  sessions.sort((a, b) => a.number - b.number)
  const strip = <T extends { file: string }>({ file: _file, ...rest }: T) => rest
  const content: ExampleContent = {
    world: world ?? blankWorld(),
    pages: pages.map(strip),
    sessions: sessions.map(strip),
  }
  return { content, problems, version }
}

/** Formats problems for a person to read: one line each, errors first. */
export function describeProblems(problems: Problem[], folder = ''): string {
  return [...problems]
    .sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1))
    .map((p) => `${p.level === 'error' ? 'ERROR' : 'warning'}  ${p.file.startsWith('src/') ? '' : folder}${p.file}${p.line ? `, line ${p.line}` : ''}: ${p.message}`)
    .join('\n')
}

// ───────────────────────────── Files ─────────────────────────────

function splitFile(file: string, raw: string, problems: Problem[]): Split | undefined {
  // Windows saves lines ending \r\n, and some editors start a file with an invisible marker.
  const src = raw.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  const fail = (message: string, line?: number) => void problems.push({ file, line, message, level: 'error' })
  if (!src.startsWith('---\n')) return fail('The file must start with a line of three dashes (---), then its settings, then another --- line.', 1)
  const end = src.indexOf('\n---\n', 3)
  const close = end < 0 && src.endsWith('\n---') ? src.length - 4 : end
  if (close < 0) return fail('The settings at the top never end: add a line of three dashes (---) after them.', 1)
  const front = src.slice(4, close + 1)
  let settings: unknown
  try {
    settings = front.trim() ? parseYaml(front, { uniqueKeys: true }) : {}
  } catch (e) {
    if (e instanceof YAMLParseError) {
      const line = (e.linePos?.[0].line ?? 0) + 1
      return fail(`${yamlHint(e, front.split('\n')[line - 2] ?? '')}`, line)
    }
    throw e
  }
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return fail('The settings at the top should be lines like "name: Cinderford".', 2)

  // "#" after a space starts a comment, which silently cuts the text short ("the #1 rogue").
  // A real comment is written "# like this", with a space.
  front.split('\n').forEach((line, i) => {
    if (/^\s*#/.test(line) || /["']/.test(line)) return
    if (/\s#\S/.test(line)) problems.push({ file, line: i + 2, message: 'Everything after " #" on this line is ignored. If the # is part of the text, put the text in quotes.', level: 'warning' })
  })

  const lines = new Map<string, number>()
  front.split('\n').forEach((line, i) => {
    const m = line.match(/^([A-Za-z][\w ()]*):/)
    if (m && !lines.has(m[1])) lines.set(m[1], i + 2)
  })

  // The text after the settings, cut into parts at lines like "== GM notes ==".
  const bodyStart = close + 5
  const body = src.slice(bodyStart)
  const firstLine = src.slice(0, bodyStart).split('\n').length
  const parts = new Map<string, string>()
  let current = ''
  let buf: string[] = []
  let bufStart = firstLine
  const flush = () => {
    parts.set(current, buf.join('\n').trim())
    const lead = buf.findIndex((l) => l.trim())
    if (lead >= 0) lines.set(`text ${current}`, bufStart + lead)
  }
  body.split('\n').forEach((line, i) => {
    const m = line.match(/^==\s*(.+?)\s*==\s*$/)
    if (!m) return void buf.push(line)
    flush()
    const name = m[1].toLowerCase()
    if (parts.has(name)) fail(`"== ${m[1]} ==" appears twice.`, firstLine + i)
    current = name
    lines.set(`== ${name}`, firstLine + i)
    buf = []
    bufStart = firstLine + i + 1
  })
  flush()
  checkSecrets(file, body, firstLine, problems)
  return { settings: settings as Record<string, unknown>, text: parts.get('') ?? '', parts, lines }
}

/** Turns the YAML library's message into advice. */
function yamlHint(e: YAMLParseError, line: string): string {
  const msg = e.message.split('\n')[0].replace(/ at line \d+, column \d+:?$/, '')
  if (e.code === 'TAB_AS_INDENT') return 'Indent with spaces, not tabs.'
  if (e.code === 'DUPLICATE_KEY') return `A setting appears twice (${msg}).`
  if (/mapping|BLOCK_AS_IMPLICIT_KEY/.test(msg + e.code) && /:\s/.test(line))
    return `This setting's text has a colon and a space in it. Put the whole text in "double quotes". (${msg})`
  if (e.code === 'MISSING_CHAR' || e.code === 'UNEXPECTED_TOKEN') return `Something is unfinished here, like a quote, [ or { that is never closed. (${msg})`
  return `The settings can't be read here: ${msg}`
}

/** Warns about :::gm or :::for passages that are never closed, since the rest of the page then stays secret. */
function checkSecrets(file: string, body: string, firstLine: number, problems: Problem[]) {
  const opener = /^[ \t]*:::[ \t]*(foryou|gm|for)(?![a-z0-9])(.*)$/i
  const closer = /^[ \t]*:::[ \t]*$/
  const open: number[] = []
  body.split('\n').forEach((line, i) => {
    const m = line.match(opener)
    if (m) {
      // A passage written on one line (":::gm::: text :::") closes itself.
      if (!/:::[ \t]*$/.test(m[2]) || !m[2].trim()) open.push(firstLine + i)
    } else if (closer.test(line)) {
      if (open.length) open.pop()
      else problems.push({ file, line: firstLine + i, message: 'A closing ::: line with no :::gm or :::for above it.', level: 'warning' })
    }
  })
  for (const line of open)
    problems.push({ file, line, message: 'This secret passage is never closed with a ::: line, so everything after it is hidden from players too.', level: 'warning' })
}

function reporter(file: string, split: Split, problems: Problem[]): Report {
  return (message, setting, level = 'error') =>
    problems.push({ file, line: typeof setting === 'number' ? setting : setting ? split.lines.get(setting) : undefined, message, level })
}

// ───────────────────────────── Reading values ─────────────────────────────

/** Reads settings one by one, complaining about anything misspelt or of the wrong kind. */
function reader(split: Split, report: Report, known: string[]) {
  const s = split.settings
  for (const key of Object.keys(s)) {
    if (known.includes(key)) continue
    const near = nearest(key, known)
    report(`Unknown setting "${key}".${near ? ` Did you mean "${near}"?` : ''}`, key)
  }
  const text = (key: string, required = false): string | undefined => {
    const v = s[key]
    if (v === undefined || v === null) {
      if (required) report(`"${key}" is missing.`)
      return undefined
    }
    if (typeof v === 'string') return v
    if (typeof v === 'number' || typeof v === 'boolean') return String(v)
    report(`"${key}" should be plain text.`, key)
    return undefined
  }
  const yes = (key: string): boolean | undefined => {
    const v = s[key]
    if (v === undefined || v === null) return undefined
    if (typeof v === 'boolean') return v
    if (v === 'yes' || v === 'no') return v === 'yes'
    report(`"${key}" should be true or false.`, key)
    return undefined
  }
  const num = (key: string, required = false): number | undefined => {
    const v = s[key]
    if (v === undefined || v === null) {
      if (required) report(`"${key}" is missing.`)
      return undefined
    }
    if (typeof v === 'number' && Number.isFinite(v)) return v
    report(`"${key}" should be a number.`, key)
    return undefined
  }
  const list = (key: string): string[] | undefined => {
    const v = s[key]
    if (v === undefined || v === null) return undefined
    if (typeof v === 'string') return [v]
    if (Array.isArray(v) && v.every((x) => typeof x === 'string' || typeof x === 'number')) return v.map(String)
    report(`"${key}" should be a list, like [one, two].`, key)
    return undefined
  }
  const oneOf = <T extends string>(key: string, options: readonly T[]): T | undefined => {
    const v = text(key)
    if (v === undefined) return undefined
    if ((options as readonly string[]).includes(v)) return v as T
    report(`"${key}" can be ${options.join(', ')}, not "${v}".`, key)
    return undefined
  }
  const records = (key: string): Record<string, unknown>[] | undefined => {
    const v = s[key]
    if (v === undefined || v === null) return undefined
    if (Array.isArray(v) && v.every((x) => x && typeof x === 'object' && !Array.isArray(x))) return v as Record<string, unknown>[]
    report(`"${key}" should be a list of entries, each starting with "- ".`, key)
    return undefined
  }
  return { s, text, yes, num, list, oneOf, records }
}

/** Checks one entry of a list (a relation, a foe) has the right parts. */
function entry<T>(rec: unknown, where: string, setting: string, report: Report, spec: Record<string, 'text' | 'text?' | 'num' | 'num?' | 'yes?'>): T | undefined {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) {
    report(`${where} should be written like { ${Object.keys(spec).filter((k) => !spec[k].endsWith('?')).map((k) => `${k}: …`).join(', ')} }.`, setting)
    return undefined
  }
  for (const k of Object.keys(rec)) {
    if (k in spec) continue
    const near = nearest(k, Object.keys(spec))
    report(`${where}: unknown part "${k}".${near ? ` Did you mean "${near}"?` : ''}`, setting)
  }
  const out: Record<string, string | number | boolean | undefined> = {}
  let ok = true
  for (const [k, kind] of Object.entries(spec)) {
    const v = (rec as Record<string, unknown>)[k]
    const optional = kind.endsWith('?')
    if (v === undefined || v === null) {
      if (!optional) {
        report(`${where}: "${k}" is missing.`, setting)
        ok = false
      }
      continue
    }
    const want = kind.startsWith('text') ? 'plain text' : kind.startsWith('num') ? 'a number' : 'true or false'
    if (kind.startsWith('text') && (typeof v === 'string' || typeof v === 'number')) out[k] = String(v)
    else if (kind.startsWith('num') && typeof v === 'number') out[k] = v
    else if (kind === 'yes?' && typeof v === 'boolean') out[k] = v
    else {
      ok = false
      report(`${where}: "${k}" should be ${want}.`, setting)
    }
  }
  return ok ? (out as T) : undefined
}

/** Reads "14 Ashfall 3011" (or "14 9 3011") with the world's month names. */
function readDate(v: unknown, months: string[], setting: string, report: Report): CalDate | undefined {
  if (v === undefined || v === null) return undefined
  const m = String(v).trim().match(/^(\d{1,3})\s+(.+?)\s+(-?\d+)$/)
  const fail = () => void report(`"${setting}" should be a date like "14 Ashfall 3011" (day, month, year).`, setting)
  if (!m) return fail()
  const day = Number(m[1])
  const name = m[2].toLowerCase()
  const month = /^\d+$/.test(name) ? Number(name) : months.findIndex((n) => n.toLowerCase() === name) + 1
  if (month < 1 || (months.length && month > months.length)) {
    report(`"${setting}": no month called "${m[2]}". The months are ${months.join(', ')}.`, setting)
    return undefined
  }
  if (day < 1) return fail()
  return { year: Number(m[3]), month, day }
}

/** "- one" lines, as written under "== Entries ==" or "== Clues ==". */
function listLines(text: string | undefined): string[] | undefined {
  if (text === undefined) return undefined
  return text
    .split('\n')
    .map((l) => l.replace(/^\s*[-*]\s+/, '').trim())
    .filter(Boolean)
}

function checkParts(split: Split, report: Report, allowed: string[]) {
  for (const name of split.parts.keys()) {
    if (name === '' || allowed.includes(name)) continue
    report(`Unknown part "== ${name} ==". This file can have: ${allowed.map((a) => `== ${a} ==`).join(', ') || 'no parts'}.`, `== ${name}`)
  }
}

// ───────────────────────────── Pages, sessions, world ─────────────────────────────

/** The first thing written that isn't in what was read back (as "field.t: blue"), or nothing when all of it was kept. */
function notKept(written: unknown, read: unknown, at = ''): string | undefined {
  if (Array.isArray(written)) {
    for (const [i, w] of written.entries()) {
      // The app keeps a list in its own order, so each written entry only has to be found somewhere in it.
      if (!Array.isArray(read) || !read.some((r) => !notKept(w, r))) return notKept(w, Array.isArray(read) ? read.find((r) => (r as { what?: unknown })?.what === (w as { what?: unknown })?.what) : undefined, `${at}[${i + 1}]`) ?? `${at}[${i + 1}]`
    }
    return undefined
  }
  if (written && typeof written === 'object') {
    for (const [k, w] of Object.entries(written)) {
      const r = read && typeof read === 'object' ? (read as Record<string, unknown>)[k] : undefined
      const lost = notKept(w, r, at ? `${at}.${k}` : k)
      if (lost) return lost
    }
    return undefined
  }
  return written === read ? undefined : `${at}: ${String(written)}`
}

function readPage(key: string, split: Split, report: Report, months: string[]): ExPage | undefined {
  const r = reader(split, report, PAGE_SETTINGS)
  checkParts(split, report, ['gm notes', 'entries'])
  const written = r.text('type', true)
  if (written === 'thread') report('Loose threads are quests now: write "type: quest" (and "questStatus" for "threadStatus"). It is read as a quest.', 'type', 'warning')
  const kind = KINDS.find((k) => k === written)
  const type = written === 'thread' ? 'quest' : kind ? 'custom' : written
  if (type && !TYPES.includes(type)) report(`"type" can be ${ALL_TYPES.join(', ')}, not "${type}".`, 'type')
  const name = r.text('name', true)
  if (!type || !TYPES.includes(type) || !name) return undefined

  const fields: NonNullable<ExPage['fields']> = []
  for (const [setting, gm] of [['fields', false], ['gmFields', true]] as const) {
    const v = r.s[setting]
    if (v === undefined || v === null) continue
    if (typeof v !== 'object' || Array.isArray(v)) {
      report(`"${setting}" should be lines like "Ancestry: Orc", indented under it.`, setting)
      continue
    }
    for (const [k, value] of Object.entries(v)) {
      if (value !== null && typeof value === 'object') report(`"${setting}": "${k}" should be plain text.`, setting)
      else fields.push({ key: k, value: value === null ? '' : String(value), ...(gm ? { gm: true } : {}) })
    }
  }

  const relations = r.records('relations')?.flatMap((rec, i) => {
    const e = entry<NonNullable<ExPage['relations']>[number]>(rec, `relation ${i + 1}`, 'relations', report, { to: 'text', kind: 'text', note: 'text?', known: 'yes?' })
    return e ? [e] : []
  })
  const clocks = r.records('clocks')?.flatMap((rec, i) => {
    const e = entry<NonNullable<ExPage['clocks']>[number]>(rec, `clock ${i + 1}`, 'clocks', report, { name: 'text', segments: 'num', filled: 'num', known: 'yes?' })
    return e ? [e] : []
  })
  // A coat of arms, written as the app keeps one (the design in words, never a picture).
  const armsWritten = r.s.arms
  const arms = armsWritten && typeof armsWritten === 'object' && !Array.isArray(armsWritten) ? readArms({ v: 1, ...armsWritten }) : undefined
  if (armsWritten !== undefined && armsWritten !== null && !arms)
    report('"arms" should be a coat of arms as the app keeps it, like "arms: { field: { kind: plain, t: azure }, main: { what: tower, n: 3, t: argent } }". The easy way is to make it in the app.', 'arms')
  // The app mends what it can't read (a misspelt colour turns white), so a slip here would pass unseen: say what was dropped.
  const lost = arms ? notKept(armsWritten, arms) : undefined
  if (lost) report(`"arms": the app can't read "${lost}", so it would be left out or changed. Check the spelling against docs/EDITING.md.`, 'arms')
  const image = r.text('image')
  if (image && !ART.includes(image.split(':')[0]))
    report(`"image": pictures start with ${ART.map((a) => `${a}:`).join(', ')} (or are "cover").`, 'image', 'warning')
  if (type !== 'table' && split.parts.has('entries')) report('Only random tables have "== Entries ==".', '== entries')
  const shopOpen = r.yes('shopOpen')
  if (shopOpen && type !== 'shop') report('"shopOpen" only does anything on a shop (type: shop): players buy what a shop holds.', 'shopOpen', 'warning')
  // Wants and hooks are a player character's (the box on their page); the GM's own never reach players.
  const hooks = r.list('hooks')
  const gmHooks = r.list('gmHooks')
  for (const k of ['hooks', 'gmHooks'] as const)
    if (r.s[k] !== undefined && type !== 'pc') report(`"${k}" (wants and hooks) only show on a player character (type: pc).`, k, 'warning')
  // A quest's steps and rewards (the Objectives and Rewards boxes on its page): the players' own, and the GM's.
  const lines = Object.fromEntries((['steps', 'gmSteps', 'rewards', 'gmRewards'] as const).map((k) => [k, r.list(k)]))
  for (const k of Object.keys(lines)) if (r.s[k] !== undefined && type !== 'quest') report(`"${k}" only shows on a quest (type: quest).`, k, 'warning')
  const page: ExPage = {
    key,
    type: type as EntityType,
    kind,
    name,
    summary: r.text('summary'),
    body: split.text || undefined,
    gmNotes: split.parts.get('gm notes') || undefined,
    players: r.yes('players'),
    parent: r.text('parent'),
    tags: r.list('tags'),
    gmTags: r.list('gmTags'),
    fields: fields.length ? fields : undefined,
    aliases: r.list('aliases'),
    image,
    arms,
    status: r.oneOf('status', STATUS as LifeStatus[]),
    statusKnown: r.yes('statusKnown'),
    relations,
    clocks,
    age: r.text('age'),
    when: readDate(r.s.when, months, 'when', report),
    until: readDate(r.s.until, months, 'until', report),
    date: r.text('date'),
    order: r.num('order'),
    questStatus: r.oneOf('questStatus', QUEST as NonNullable<ExPage['questStatus']>[]) ?? THREAD_STAGE[r.oneOf('threadStatus', Object.keys(THREAD_STAGE)) ?? ''],
    threadUrgency: r.oneOf('threadUrgency', URGENCY as NonNullable<ExPage['threadUrgency']>[]),
    raisedIn: r.num('raisedIn'),
    tiedOffIn: r.num('tiedOffIn'),
    entries: listLines(split.parts.get('entries')),
    heldBy: r.text('heldBy'),
    quantity: r.num('quantity'),
    shopOpen: shopOpen || undefined,
    hooks: hooks?.length ? hooks : undefined,
    gmHooks: gmHooks?.length ? gmHooks : undefined,
    ...Object.fromEntries(Object.entries(lines).filter(([, v]) => v?.length)),
    session: r.num('session'),
    template: r.yes('template'),
  }
  if (type === 'event' && page.order === undefined)
    report('Timeline events need an "order" (a number): events in the same part of history are shown smallest first.', undefined, 'warning')
  if (type !== 'event' && (page.age || page.when || page.until || page.date || (page.order !== undefined && kind !== 'chapter')))
    report('"age", "when", "until", "date" and "order" only do anything on events (type: event), and "order" on a story\'s chapters.', undefined, 'warning')
  if (kind === 'chapter' && !page.parent) report('A chapter needs a "parent": the key of the story it is in.')
  if (kind === 'chapter' && page.order === undefined) report('A chapter needs an "order" (a number): a story\'s chapters are read smallest first.', undefined, 'warning')
  if (page.session !== undefined && kind !== 'chapter') report('"session" is for a story\'s chapter: the session it draws on.', 'session', 'warning')
  if (page.until && !page.when) report('"until" (the day an event ended) needs a "when" (the day it started).', undefined, 'warning')
  if (page.until && page.when && [page.until.year - page.when.year, page.until.month - page.when.month, page.until.day - page.when.day].find((n) => n !== 0)! < 0)
    report('"until" is before "when": an event ends after it starts.', undefined, 'warning')
  // Leave out what wasn't written, so the loader's defaults apply.
  for (const k of Object.keys(page) as (keyof ExPage)[]) if (page[k] === undefined) delete page[k]
  return page
}

function readSession(split: Split, report: Report, months: string[]): ExSession | undefined {
  const r = reader(split, report, SESSION_SETTINGS)
  checkParts(split, report, ['what happened', 'recap', 'strong start', 'scenes', 'clues', 'lectern'])
  const number = r.num('number', true)
  const title = r.text('title', true)
  if (number === undefined || !title) return undefined
  const encounters = r.records('encounters')?.flatMap((rec, i) => {
    const where = `encounter ${i + 1}`
    const { foes: foesRaw = [], ...rest } = rec
    const e = entry<{ name: string; notes?: string }>(rest, where, 'encounters', report, { name: 'text', notes: 'text?' })
    if (!Array.isArray(foesRaw)) return report(`${where}: "foes" should be a list.`, 'encounters'), []
    const foes = foesRaw.flatMap((f, j) => {
      const foe = entry<ExFoe>(f, `${where}, foe ${j + 1}`, 'encounters', report, { name: 'text', count: 'num', hp: 'num?', ac: 'text?', side: 'text', page: 'text?' })
      if (foe && !SIDES.includes(foe.side)) report(`${where}, foe ${j + 1}: "side" can be ${SIDES.join(', ')}.`, 'encounters')
      return foe ? [foe] : []
    })
    return e ? [{ name: e.name, notes: e.notes ?? '', foes }] : []
  })
  const lecternRaw = r.s.lectern
  let lectern: ExSession['lectern']
  if (lecternRaw !== undefined || split.parts.has('lectern')) {
    const rec = lecternRaw && typeof lecternRaw === 'object' && !Array.isArray(lecternRaw) ? (lecternRaw as Record<string, unknown>) : {}
    if (lecternRaw !== undefined && lecternRaw !== rec) report('"lectern" should have "scene" and "present" indented under it.', 'lectern')
    const present = rec.present
    if (present !== undefined && !Array.isArray(present)) report('"lectern": "present" should be a list of page keys.', 'lectern')
    lectern = { scene: rec.scene === undefined ? undefined : String(rec.scene), sceneText: split.parts.get('lectern') ?? '', present: Array.isArray(present) ? present.map(String) : undefined }
  }
  const strongStart = split.parts.get('strong start')
  const scenes = readScenes(split.parts.get('scenes'), split.lines.get('text scenes') ?? 0, report, encounters ?? [])
  const clues = listLines(split.parts.get('clues'))
  const hasPrep = strongStart !== undefined || scenes || clues || encounters?.length
  return {
    number,
    title,
    players: r.yes('players'),
    worldDate: readDate(r.s.worldDate, months, 'worldDate', report),
    notes: split.text,
    happened: split.parts.get('what happened'),
    recap: split.parts.get('recap'),
    pages: r.list('pages'),
    prep: hasPrep ? { strongStart: strongStart ?? '', scenes: scenes ?? [], clues: clues ?? [], encounters: encounters ?? [] } : undefined,
    lectern,
  }
}

/** The parts a scene card can have, written under its scene (see docs/EDITING.md). */
const CARD = ['where', 'who', 'fight', 'show', 'reveal']

/**
 * The "== Scenes ==" part: one scene per "- " line. Lines indented under a scene are its scene card:
 * "where: lantern-hill", "who: [ fennick, kettle ]", "fight: The drowned walk", "show: h-pay-notice",
 * "reveal: [ ... ]", and "> " lines of read-aloud text (one paragraph each). A scene with nothing
 * under it is a plain line, as scenes always were.
 */
function readScenes(text: string | undefined, firstLine: number, report: Report, encounters: { name: string }[]): ExScene[] | undefined {
  if (text === undefined) return undefined
  const scenes: (ExScene & { seen: Set<string> })[] = []
  text.split('\n').forEach((raw, i) => {
    if (!raw.trim()) return
    const line = firstLine + i
    const last = scenes.at(-1)
    if (last && /^\s/.test(raw)) {
      const quote = raw.match(/^\s+>\s?(.*)$/)
      if (quote) {
        // A bare ">" (a gap between paragraphs, as in the GM notes) adds nothing.
        const para = quote[1].trim()
        if (para) last.readAloud = last.readAloud ? `${last.readAloud}\n\n${para}` : para
        return
      }
      const m = raw.match(/^\s+([A-Za-z]+):\s*(.*)$/)
      if (m) {
        const [, setting, value] = m
        const name = setting.toLowerCase()
        const n = scenes.length
        if (!CARD.includes(name)) {
          const near = nearest(name, CARD)
          return report(`Scene ${n}: unknown "${setting}". Under a scene you can write ${CARD.map((c) => `${c}:`).join(', ')} or > read-aloud text.${near ? ` Did you mean "${near}"?` : ''}`, line)
        }
        if (last.seen.has(name)) return report(`Scene ${n}: "${name}" appears twice.`, line)
        last.seen.add(name)
        const v = value.trim()
        if (!v) return report(`Scene ${n}: "${name}" is empty.`, line, 'warning')
        if (name === 'who' || name === 'reveal') {
          const keys = v.replace(/^\[|\]$/g, '').split(',').map((k) => k.trim()).filter(Boolean)
          last[name as 'who' | 'reveal'] = keys
        } else if (name === 'fight') {
          const enc = encounters.find((e) => e.name.toLowerCase() === v.toLowerCase())
          if (!enc)
            return report(
              `Scene ${n}: "fight" should be the name of one of this session's encounters${encounters.length ? ` (${encounters.map((e) => `"${e.name}"`).join(', ')})` : ', and it has none'}, not "${v}".`,
              line,
            )
          last.fight = enc.name
        } else if (/[\s,[\]]/.test(v)) {
          return report(`Scene ${n}: "${name}" should be one page key, like "lantern-hill".`, line)
        } else last[name as 'where' | 'show'] = v
        return
      }
    }
    scenes.push({ text: raw.replace(/^\s*[-*]\s+/, '').trim(), seen: new Set() })
  })
  return scenes.map(({ seen: _seen, ...sc }) => sc)
}

function readWorld(split: Split, report: Report): { world?: ExWorld; version: number } {
  const r = reader(split, report, WORLD_SETTINGS)
  checkParts(split, report, [])
  const version = r.num('version') ?? 1
  const name = r.text('name', true)
  const obj = (key: string) => {
    const v = r.s[key]
    if (v === undefined || v === null) return {}
    if (typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>
    report(`"${key}" should have its settings indented under it.`, key)
    return {}
  }
  const strs = (v: unknown, where: string, key: string) => {
    if (v === undefined) return []
    if (Array.isArray(v)) return v.map(String)
    report(`${where} should be a list.`, key)
    return []
  }

  const cal = obj('calendar')
  const months = (Array.isArray(cal.months) ? (cal.months as unknown[]) : []).flatMap((m, i) => {
    const e = entry<WorldCalendar['months'][number]>(m, `calendar: month ${i + 1}`, 'calendar', report, { name: 'text', days: 'num' })
    return e ? [e] : []
  })
  if (!months.length) report('calendar: "months" needs at least one month.', 'calendar')
  const moons = (Array.isArray(cal.moons) ? (cal.moons as unknown[]) : []).flatMap((m, i) => {
    const e = entry<WorldCalendar['moons'][number]>(m, `calendar: moon ${i + 1}`, 'calendar', report, { name: 'text', cycle: 'num', offset: 'num' })
    return e ? [e] : []
  })
  const today = readDate(cal.today, months.map((m) => m.name), 'calendar', report)
  // Holidays are written "{ name: Doorsnight, day: 1 Leafrot }": a day and a month, no year.
  const holidays = (Array.isArray(cal.holidays) ? (cal.holidays as unknown[]) : []).flatMap((h, i) => {
    const where = `calendar: holiday ${i + 1}`
    const e = entry<{ name: string; day: string }>(h, where, 'calendar', report, { name: 'text', day: 'text' })
    if (!e) return []
    const m = e.day.trim().match(/^(\d{1,2})\s+(.+)$/)
    const month = m ? months.findIndex((n) => n.name.toLowerCase() === m[2].toLowerCase()) : -1
    if (!m || month < 0) return report(`${where}: "day" should be a day and a month, like "1 ${months[0]?.name ?? 'Hollowfrost'}".`, 'calendar'), []
    const d = { month: month + 1, day: Number(m[1]) }
    if (d.day < 1 || d.day > months[month].days) return report(`${where}: ${months[month].name} has ${months[month].days} days.`, 'calendar'), []
    return [{ name: e.name, month: d.month - 1, day: d.day }]
  })
  if (cal.holidays !== undefined && !Array.isArray(cal.holidays)) report('calendar: "holidays" should be a list.', 'calendar')
  for (const k of Object.keys(cal))
    if (!['preset', 'months', 'weekdays', 'era', 'moons', 'weekdayOffset', 'today', 'holidays'].includes(k)) report(`calendar: unknown setting "${k}".`, 'calendar')
  const calendar: WorldCalendar = {
    preset: cal.preset === undefined ? undefined : String(cal.preset),
    months,
    weekdays: strs(cal.weekdays, 'calendar: "weekdays"', 'calendar'),
    era: cal.era === undefined ? '' : String(cal.era),
    moons,
    weekdayOffset: typeof cal.weekdayOffset === 'number' ? cal.weekdayOffset : undefined,
    holidays: holidays.length ? holidays : undefined,
    // The app counts months from 0.
    today: today && { ...today, month: today.month - 1 },
  }

  const ages = (r.records('ages') ?? []).flatMap((rec, i) => {
    const e = entry<ExAge>(rec, `age ${i + 1}`, 'ages', report, { key: 'text', name: 'text', span: 'text?', summary: 'text?' })
    return e ? [e] : []
  })
  const safetyRaw = r.s.safety === undefined ? undefined : obj('safety')
  const camp = obj('campaign')
  const partyCoin = r.records('partyCoin')?.flatMap((rec, i) => {
    const e = entry<NonNullable<ExWorld['partyCoin']>[number]>(rec, `coin ${i + 1}`, 'partyCoin', report, { name: 'text', amount: 'num' })
    return e ? [e] : []
  })
  // A world with no campaign is a setting only (a worldbuilding world); one that has a campaign must name it.
  const hasCampaign = r.s.campaign !== undefined && r.s.campaign !== null
  if (hasCampaign && !camp.name) report('campaign: "name" is missing.', 'campaign')
  const sheets = readSheets(r.s.sheets, report)
  const kit = r.s.kit === undefined || r.s.kit === null ? undefined : readKit(obj('kit'), report)
  if (!name) return { version }
  return {
    version,
    world: {
      name,
      description: split.text,
      system: r.text('system') ?? '',
      color: r.text('color'),
      cover: r.text('cover'),
      calendar,
      ages,
      safety: safetyRaw && {
        lines: strs(safetyRaw.lines, 'safety: "lines"', 'safety'),
        veils: strs(safetyRaw.veils, 'safety: "veils"', 'safety'),
        notes: safetyRaw.notes === undefined ? '' : String(safetyRaw.notes),
        xcard: safetyRaw.xcard === true,
      },
      partyCoin,
      ...(sheets ? { sheets } : {}),
      ...(hasCampaign ? { campaign: { name: String(camp.name ?? ''), description: String(camp.description ?? '') } } : {}),
      ...(kit ? { kit } : {}),
    },
  }
}

/**
 * The "kit" setting of a starter kit's world.md (worlds/kit-*, docs/EDITING.md): its line and what is
 * in it for the chooser, and the names its "Make it yours" card offers to change, each a page by key
 * with what it is and one line on its role ("- { page: nell-cotter, what: The carter, role: Walks in
 * without their wagon }"), and the surprise names it is dealt from when the page's kind isn't enough.
 */
function readKit(raw: Record<string, unknown>, report: Report): ExKit | undefined {
  for (const k of Object.keys(raw)) if (!['line', 'holds', 'names'].includes(k)) report(`kit: unknown setting "${k}". A kit has line, holds and names.`, 'kit')
  const line = typeof raw.line === 'string' ? raw.line.trim() : ''
  const holds = typeof raw.holds === 'string' ? raw.holds.trim() : ''
  if (!line) report('kit: "line" is missing: one line for the kit\'s card on the chooser.', 'kit')
  if (!holds) report('kit: "holds" is missing: what is in the kit, in a few words.', 'kit')
  if (!Array.isArray(raw.names) || !raw.names.length) {
    report('kit: "names" should be a list of the names the card offers to change, each like { page: the-key, what: The town, role: one line }.', 'kit')
    return undefined
  }
  const names = raw.names.flatMap((rec, i) => {
    const e = entry<{ page: string; what: string; role: string; surprise?: string }>(rec, `kit: name ${i + 1}`, 'kit', report, { page: 'text', what: 'text', role: 'text', surprise: 'text?' })
    if (!e) return []
    if (e.surprise !== undefined && !(KIT_SURPRISES as string[]).includes(e.surprise)) {
      report(`kit: name ${i + 1}: "surprise" can be ${KIT_SURPRISES.join(', ')}, not "${e.surprise}".`, 'kit')
      return []
    }
    return [{ page: e.page, what: e.what, role: e.role, ...(e.surprise ? { surprise: e.surprise as KitSurprise } : {}) }]
  })
  return { line, holds, names }
}

/**
 * The "sheets" setting in world.md: for a kind of page (location, npc, faction…), its details in
 * order. Each row is a heading ("- heading: At a glance") or a detail ("- { name: Realm, kind: link,
 * of: faction }"); a detail with no kind is a word or two.
 */
function readSheets(raw: unknown, report: Report): Record<string, SheetField[]> | undefined {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'object' || Array.isArray(raw)) return void report('"sheets" should have a kind of page (location, npc, faction…) indented under it, then its details as a list.', 'sheets')
  const out: Record<string, SheetField[]> = {}
  for (const [type, rows] of Object.entries(raw)) {
    if (!SHEET_TYPES.includes(type)) {
      const near = nearest(type, SHEET_TYPES)
      report(`sheets: "${type}" isn't a kind of page. The kinds are ${SHEET_TYPES.join(', ')}.${near ? ` Did you mean "${near}"?` : ''}`, 'sheets')
      continue
    }
    if (!Array.isArray(rows)) {
      report(`sheets: "${type}" should be a list of details, each starting with "- ".`, 'sheets')
      continue
    }
    const sheet: SheetField[] = []
    for (const [i, row] of rows.entries()) {
      const where = `sheets: ${type}, row ${i + 1}`
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        report(`${where} should be written like { name: Realm, kind: link } or { heading: At a glance }.`, 'sheets')
        continue
      }
      const rec = row as Record<string, unknown>
      for (const k of Object.keys(rec)) if (!['heading', 'name', 'kind', 'options', 'of', 'boxes', 'gm'].includes(k)) report(`${where}: unknown part "${k}".`, 'sheets')
      if (rec.heading !== undefined) {
        sheet.push({ name: String(rec.heading), kind: 'heading' })
        continue
      }
      if (rec.name === undefined || rec.name === null || typeof rec.name === 'object') {
        report(`${where}: "name" is missing.`, 'sheets')
        continue
      }
      const kind = rec.kind === undefined ? 'text' : String(rec.kind)
      if (!(SHEET_KINDS as string[]).includes(kind)) {
        report(`${where}: "kind" can be ${SHEET_KINDS.join(', ')}, not "${kind}".`, 'sheets')
        continue
      }
      const options = Array.isArray(rec.options) ? rec.options.map(String) : undefined
      if (rec.options !== undefined && !options) report(`${where}: "options" should be a list, like [Town, Village].`, 'sheets')
      if (kind === 'pick' && !options?.length) report(`${where}: a pick-list needs "options", like [Town, Village].`, 'sheets')
      if (rec.of !== undefined && !TYPES.includes(String(rec.of))) report(`${where}: "of" should be a kind of page (${TYPES.join(', ')}).`, 'sheets')
      sheet.push({
        name: String(rec.name),
        kind: kind as SheetField['kind'],
        ...(options?.length ? { options } : {}),
        ...(rec.of !== undefined ? { of: String(rec.of) } : {}),
        ...(typeof rec.boxes === 'number' ? { boxes: rec.boxes } : {}),
        ...(rec.gm === true ? { gm: true } : {}),
      })
    }
    out[type] = sheet
  }
  return Object.keys(out).length ? out : undefined
}

function blankWorld(): ExWorld {
  return { name: 'Example', description: '', system: '', calendar: { months: [], weekdays: [], era: '', moons: [] }, ages: [], campaign: { name: 'Campaign', description: '' } }
}

// ───────────────────────────── Across files ─────────────────────────────

/** How a ticked "yes or no" detail may be typed (as isTicked in src/details.ts reads it). */
const TICKED = /^(yes|y|true|x|✓|✔|1|on|ticked)$/i

/**
 * Makes the details a sheet calls links, dates and tick boxes into real ones. A link written as a
 * page's name (or key) keeps that page's key in `to`; a date written in full ("3 Blossom 140") keeps
 * its day in `when`, months counting from 1; a tick box is "Yes" or isn't kept at all. Anything
 * else stays the plain words it was, which is always allowed.
 */
function applySheets(pages: (ExPage & { file: string })[], world: ExWorld | undefined, problems: Problem[]) {
  if (!world?.sheets) return
  const warn = (file: string, message: string) => void problems.push({ file, message, level: 'warning' })
  const months = world.calendar.months.map((m) => m.name.toLowerCase())
  const byName = new Map<string, ExPage>()
  for (const p of pages) for (const n of [p.key, p.name, ...(p.aliases ?? [])]) if (!byName.has(n.trim().toLowerCase())) byName.set(n.trim().toLowerCase(), p)
  for (const p of pages) {
    const sheet = world.sheets[p.kind ?? p.type]
    if (!sheet || !p.fields) continue
    const rows = new Map(sheet.map((x) => [x.name.trim().toLowerCase(), x]))
    p.fields = p.fields.flatMap((f) => {
      const row = rows.get(f.key.trim().toLowerCase())
      const value = f.value.trim()
      if (!row || !value) return [f]
      if (row.kind === 'link') {
        const to = byName.get(value.replace(/^\[\[|\]\]$/g, '').trim().toLowerCase())
        if (!to) return warn(p.file, `"${f.key}: ${value}" is a link on this kind of page's sheet, but no page has that name, alias or key. It stays as plain words.`), [f]
        return [{ ...f, value: to.name, to: to.key }]
      }
      if (row.kind === 'date') {
        const m = value.match(/^(\d{1,3})\s+(.+?)\s+(-?\d+)$/)
        const month = m ? months.indexOf(m[2].toLowerCase()) : -1
        // A year alone, or "about 60 years before", is still a fine thing to write: it just isn't a day on the calendar.
        if (!m || month < 0) return [f]
        return [{ ...f, when: { year: Number(m[3]), month: month + 1, day: Number(m[1]) } }]
      }
      if (row.kind === 'check') return TICKED.test(value) ? [{ ...f, value: 'Yes' }] : []
      if (row.kind === 'pick' && row.options?.length && !row.options.some((o) => o.toLowerCase() === value.toLowerCase()))
        warn(p.file, `"${f.key}: ${value}" isn't one of its sheet's choices (${row.options.join(', ')}).`)
      return [f]
    })
  }
}

function checkReferences(
  pages: (ExPage & { file: string })[],
  sessions: (ExSession & { file: string })[],
  world: ExWorld | undefined,
  problems: Problem[],
  unreadable: Set<string>,
  maps: MapRefs[],
) {
  const err = (file: string, message: string, level: Problem['level'] = 'error') => void problems.push({ file, message, level })
  const byKey = new Map<string, string>()
  for (const p of pages) {
    const other = byKey.get(p.key)
    if (other) err(p.file, `Two pages have the key "${p.key}" (also ${other}). Rename one of the files.`)
    else byKey.set(p.key, p.file)
  }
  const page = (file: string, key: string | undefined, what: string) => {
    if (key && !byKey.has(key) && !unreadable.has(key)) err(file, `${what}: no page with the key "${key}".${suggest(key, [...byKey.keys()])}`)
  }
  const ages = new Set(world?.ages.map((a) => a.key))
  const numbers = new Set<number>()
  for (const s of sessions) {
    if (numbers.has(s.number)) err(s.file, `Two sessions are number ${s.number}.`)
    numbers.add(s.number)
  }
  if (sessions.length && world && !world.campaign) err('world.md', 'This world has sessions but no campaign. Add "campaign:" with a "name:" under it, or take the sessions out.')
  for (const p of pages) {
    page(p.file, p.parent, '"parent"')
    for (const [i, rel] of (p.relations ?? []).entries()) page(p.file, rel.to, `relation ${i + 1}`)
    if (p.heldBy !== 'party') page(p.file, p.heldBy, '"heldBy"')
    if (p.parent === p.key) err(p.file, 'A page can\'t sit inside itself ("parent" is its own key).')
    if (p.age && p.age !== 'campaign' && !ages.has(p.age))
      err(p.file, `"age": no age with the key "${p.age}". The ages in world.md are ${[...ages].join(', ')}, or use "campaign" for something that happens in play.`)
    if (p.kind === 'chapter' && p.parent && byKey.has(p.parent) && pages.find((q) => q.key === p.parent)?.kind !== 'story') err(p.file, `"parent": "${p.parent}" isn't a story, so this chapter would be in no book.`)
    for (const n of [p.raisedIn, p.tiedOffIn, p.session]) if (n !== undefined && !numbers.has(n)) err(p.file, `There is no session number ${n}.`)
  }
  // A loop of parents (a town inside a region inside the town) would hang the sidebar.
  for (const p of pages) {
    const seen = new Set([p.key])
    let at = pages.find((q) => q.key === p.parent)
    while (at) {
      if (seen.has(at.key)) {
        err(p.file, `"parent" goes round in a circle: ${[...seen].join(' → ')} → ${at.key}.`)
        break
      }
      seen.add(at.key)
      at = pages.find((q) => q.key === at!.parent)
    }
  }
  for (const s of sessions) {
    for (const k of s.pages ?? []) page(s.file, k, '"pages"')
    for (const enc of s.prep?.encounters ?? []) for (const f of enc.foes) page(s.file, f.page, `encounter "${enc.name}"`)
    page(s.file, s.lectern?.scene, 'lectern "scene"')
    for (const k of s.lectern?.present ?? []) page(s.file, k, 'lectern "present"')
    for (const [i, sc] of (s.prep?.scenes ?? []).entries()) {
      const at = `scene ${i + 1}`
      page(s.file, sc.where, `${at} "where"`)
      for (const k of sc.who ?? []) page(s.file, k, `${at} "who"`)
      page(s.file, sc.show, `${at} "show"`)
      for (const k of sc.reveal ?? []) page(s.file, k, `${at} "reveal"`)
      const place = sc.where ? pages.find((p) => p.key === sc.where) : undefined
      if (place && place.type !== 'location' && place.type !== 'shop')
        err(s.file, `${at} "where": "${sc.where}" is a ${place.type} page, not a place (a location or shop).`, 'warning')
    }
  }
  // A starter kit: every name on its card is a page, once; it is a game world with a first session ready to run.
  if (world?.kit) {
    const seen = new Set<string>()
    for (const [i, n] of world.kit.names.entries()) {
      page('world.md', n.page, `kit: name ${i + 1}`)
      if (seen.has(n.page)) err('world.md', `kit: the page "${n.page}" is on the card twice.`)
      seen.add(n.page)
      const p = pages.find((x) => x.key === n.page)
      if (p?.type === 'pc') err(p.file, 'A starter world has no player characters of its own: the card makes the party from the names typed in it.')
    }
    if (!world.campaign) err('world.md', 'A starter world needs a campaign ("campaign:" with a "name:"), so it opens as a game world.')
    const first = sessions.find((s) => s.number === 1)
    if (!first) err('world.md', 'A starter world needs a first session: sessions/session-1.md.')
    else {
      if (!first.prep?.strongStart) err(first.file, 'A starter world\'s first session needs a "== Strong start ==".')
      if ((first.prep?.scenes.length ?? 0) < 3) err(first.file, 'A starter world\'s first session needs three scenes or more under "== Scenes ==".', 'warning')
      if ((first.prep?.clues.length ?? 0) < 4) err(first.file, 'A starter world\'s first session needs four clues or more under "== Clues ==".', 'warning')
      if (!first.prep?.encounters.length) err(first.file, 'A starter world\'s first session needs a fight under "encounters:".')
      if (first.players) err(first.file, 'A starter world\'s session is a plan not yet played: take "players" off.')
    }
    for (const p of pages) if (p.players) err(p.file, 'A starter world starts GM only: take "players" off (the card adds the party, who start visible).')
  }
  // An open shop with nothing held there has nothing to sell.
  for (const p of pages) if (p.shopOpen && p.type === 'shop' && !pages.some((x) => x.type === 'item' && x.heldBy === p.key)) err(p.file, '"shopOpen": nothing is held here, so players have nothing to buy. Give items "heldBy" this page\'s key, and a "Price" detail.', 'warning')
  const mapKeys = new Set(maps.map((m) => m.key))
  for (const m of maps) {
    const file = `src/example/maps (the ${m.name} map)`
    page(file, m.location, 'its place')
    checkTokens(m, file, pages, page, err)
    for (const [i, pin] of m.pins.entries()) {
      page(file, pin.page, `pin ${i + 1}`)
      if (pin.map && !mapKeys.has(pin.map)) err(file, `pin ${i + 1}: no map with the key "${pin.map}".`)
      // its dates (maps through time) are read with the world's month names
      for (const [what, date] of [['from', pin.from], ['until', pin.until], ...(pin.then ?? []).map((x) => ['then', x.from] as const)] as const)
        if (date !== undefined && world && !isWhen(date, world.calendar)) err(file, `pin ${i + 1} (${pin.page}): "${what}: ${date}" should be a date like "2981", "Frostcall 2981" or "14 Frostcall 2981".`)
    }
  }

  // [[Links]] go by name or alias. A link to a page nobody has written yet is allowed, so only warn.
  // Until every page can be read, the names aren't all known, so this waits.
  if (unreadable.size) return
  // (a story and its chapters are pages in the database, but links don't reach them: src/links.ts gets the pages without them)
  const isStory = (p: ExPage) => p.kind === 'story' || p.kind === 'chapter'
  const names = new Set(pages.filter((p) => !isStory(p)).flatMap((p) => [p.name, ...(p.aliases ?? [])]).map((n) => n.trim().toLowerCase()))
  const stories = new Set(pages.filter(isStory).map((p) => p.name.trim().toLowerCase()))
  const linkCheck = (file: string, text: string | undefined) => {
    for (const m of (text ?? '').matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)) {
      const name = m[1].trim()
      if (stories.has(name.toLowerCase())) err(file, `The link [[${name}]] is to a story, and links don't reach stories: write its name in bold and say it is in Stories.`, 'warning')
      else if (!names.has(name.toLowerCase())) err(file, `The link [[${name}]] has no page with that name or alias.`, 'warning')
    }
  }
  for (const p of pages) [p.body, p.gmNotes, p.summary, ...(p.entries ?? []), ...(p.steps ?? []), ...(p.gmSteps ?? []), ...(p.rewards ?? []), ...(p.gmRewards ?? [])].forEach((t) => linkCheck(p.file, t))
  for (const s of sessions) [s.notes, s.happened, s.recap, s.prep?.strongStart, ...(s.prep?.scenes ?? []).flatMap((sc) => [sc.text, sc.readAloud]), ...(s.prep?.clues ?? []), s.lectern?.sceneText].forEach((t) => linkCheck(s.file, t))
}

/**
 * A map's tokens: whose they are, on which side, and the name players see. A token for a page is named
 * by the app's own rule as it loads (a page players can't see is "Enemy 1"), so it takes no name here;
 * a token for no page is named here, and that name must not be a GM-only page's.
 */
function checkTokens(m: MapRefs, file: string, pages: ExPage[], page: (file: string, key: string | undefined, what: string) => void, err: (file: string, message: string, level?: Problem['level']) => void) {
  for (const [i, t] of (m.tokens ?? []).entries()) {
    const at = `token ${i + 1}${t.page ? ` (${t.page})` : t.name ? ` (${t.name})` : ''}`
    if (!SIDES.includes(t.side as ExFoe['side'])) err(file, `${at}: "side" can be ${SIDES.join(', ')}.`)
    if (t.page && t.name) err(file, `${at}: a token for a page is named by the app, as players may see it. Leave out "name".`)
    if (!t.page && !t.name?.trim()) err(file, `${at}: give it a "page" (a key) or, for a token with no page, a "name".`)
    page(file, t.page, at)
    const of = t.page ? pages.find((p) => p.key === t.page) : undefined
    if (t.side === 'pc' && of && of.type !== 'pc') err(file, `${at}: "side: pc" is for a player character's token, and "${t.page}" is a page of type ${of.type}.`)
    const secret = t.name ? pages.find((p) => !p.players && [p.name, ...(p.aliases ?? [])].some((n) => n.trim().toLowerCase() === t.name!.trim().toLowerCase())) : undefined
    if (secret) err(file, `${at}: players see a token's "name", and "${t.name}" is the name of a GM-only page. Write "page: ${secret.key}" instead (players then see "Enemy 1" until the page is revealed).`)
  }
  if (m.partyView && !(m.tokens ?? []).some((t) => t.side === 'pc' && t.page))
    err(file, '"partyView": the fog uncovers itself where the player characters\' tokens can see, and this map has none, so it would stay covered.', 'warning')
}

/** Whether a map pin's date reads as one: "2981", "Frostcall 2981" or "14 Frostcall 2981" (as readWhen in src/mapTime.ts reads it). */
function isWhen(text: string, calendar: WorldCalendar) {
  const m = /^(?:(?:(\d{1,3})\s+)?(\S.*?)\s+)?(-?\d{1,7})$/.exec(text.trim())
  return !!m && (m[2] === undefined || calendar.months.some((x) => x.name.trim().toLowerCase() === m[2].toLowerCase()))
}

/** How many letters must change to turn one word into the other, ignoring capitals. */
function distance(a: string, b: string): number {
  a = a.toLowerCase()
  b = b.toLowerCase()
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return d[a.length][b.length]
}

/** The closest of `options` to a misspelt word, if any is only a slip or two away. */
function nearest(word: string, options: string[]): string | undefined {
  let best: string | undefined
  let bestD = 3
  for (const o of options) {
    const d = distance(word, o)
    if (d < bestD) [best, bestD] = [o, d]
  }
  return best
}

function suggest(key: string, keys: string[]): string {
  const near = nearest(key, keys)
  return near ? ` Did you mean "${near}"?` : ''
}
