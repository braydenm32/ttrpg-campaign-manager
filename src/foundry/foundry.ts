import { gmOnly, guessType, htmlToMarkdown, type ImportedMap, type ImportedPage, type ImportPlan } from '../importers'
import { fromFoundry } from '../sheets/parse'
import { sheetSection } from '../sheets/apply'
import { isLevelDbFile, readLevelDb } from './leveldb'

/**
 * Foundry VTT, brought in: journals become pages, scenes become maps with their map notes as pins on
 * the pages they point to, actors become characters and NPCs (read like an imported character sheet)
 * and roll tables become random tables. Everything arrives GM only, like any import.
 *
 * It reads what a GM can get out of Foundry:
 *  - a world's folder (Foundry's Data folder › worlds › <the world>), picked as a folder or as a .zip:
 *    Foundry 11 and later keep each kind of thing in a LevelDB folder (data/journal/…), older ones in
 *    one file each (data/journal.db, "NeDB": one JSON line per thing, the last line for a thing wins);
 *  - a compendium the same way (packs/<name>/ or packs/<name>.db), adventures included;
 *  - the .json files "Export Data" saves for one journal, scene, actor or table.
 * The files are someone else's, so anything that doesn't look like what Foundry writes is skipped and
 * counted, never trusted.
 */

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

type Kind = 'journal' | 'scene' | 'actor' | 'table' | 'folder' | 'adventure'

/** What a Foundry document is, by its shape (an "Export Data" file doesn't say). */
export function kindOf(d: Obj): Kind | undefined {
  if (!str(d.name)) return undefined
  if (['scenes', 'journal', 'actors'].some((k) => Array.isArray(d[k]))) return 'adventure'
  if (Array.isArray(d.pages) || (typeof d.content === 'string' && !('system' in d) && !('data' in d && isObj(d.data)))) return 'journal'
  if (Array.isArray(d.notes) || Array.isArray(d.walls) || (('background' in d || 'img' in d) && 'grid' in d && 'padding' in d)) return 'scene'
  if (Array.isArray(d.results) && 'formula' in d) return 'table'
  if (Array.isArray(d.items) && (isObj(d.system) || isObj(d.data)) && typeof d.type === 'string') return 'actor'
  if (typeof d.type === 'string' && ('sorting' in d || 'folder' in d || 'parent' in d) && /^(JournalEntry|Actor|Scene|RollTable|Item|Macro|Playlist|Cards|Adventure)$/.test(d.type)) return 'folder'
  return undefined
}

/** The collections of a world's (or a compendium's) LevelDB keys, and what each holds. */
const COLLECTIONS: Record<string, Kind> = { journal: 'journal', scenes: 'scene', actors: 'actor', tables: 'table', folders: 'folder', adventures: 'adventure' }
/** A world's NeDB files, by name. */
const NEDB: Record<string, Kind> = { 'journal.db': 'journal', 'scenes.db': 'scene', 'actors.db': 'actor', 'tables.db': 'table', 'folders.db': 'folder' }

export interface FoundryDocs {
  journal: Map<string, Obj>
  scene: Map<string, Obj>
  actor: Map<string, Obj>
  table: Map<string, Obj>
  folder: Map<string, Obj>
  /** Files or things that couldn't be read, and things of other kinds (items, macros, playlists…). */
  skipped: number
}

const dir = (p: string) => p.slice(0, p.lastIndexOf('/') + 1)
const base = (p: string) => p.slice(p.lastIndexOf('/') + 1)
const decoder = new TextDecoder()

/** Every journal, scene, actor, table and folder in the files picked. */
export async function readFoundry(files: Map<string, Blob>): Promise<FoundryDocs> {
  const docs: FoundryDocs = { journal: new Map(), scene: new Map(), actor: new Map(), table: new Map(), folder: new Map(), skipped: 0 }
  let n = 0
  const add = (d: unknown, kind = isObj(d) ? kindOf(d) : undefined) => {
    if (!isObj(d) || !kind || !str(d.name)) return void docs.skipped++
    if (kind === 'adventure') {
      for (const [key, k] of [['journal', 'journal'], ['scenes', 'scene'], ['actors', 'actor'], ['tables', 'table'], ['folders', 'folder']] as const) for (const x of arr(d[key])) add(x, k)
      return
    }
    const id = str(d._id) || `x${n++}`
    docs[kind].set(id, d)
  }
  const levels = new Map<string, [string, Blob][]>()
  for (const [path, blob] of files) {
    if (isLevelDbFile(path)) {
      const d = dir(path)
      levels.set(d, [...(levels.get(d) ?? []), [path, blob]])
      continue
    }
    if (/\.db$/i.test(path)) {
      const kind = NEDB[base(path).toLowerCase()]
      const byId = new Map<string, Obj>()
      for (const line of (await blob.text()).split('\n')) {
        if (!line.trim()) continue
        try {
          const d = JSON.parse(line)
          if (!isObj(d) || '$$indexCreated' in d) continue
          if (d.$$deleted) byId.delete(str(d._id))
          else byId.set(str(d._id), d)
        } catch {
          docs.skipped++
        }
      }
      for (const d of byId.values()) add(d, kind ?? kindOf(d))
      continue
    }
    if (/\.json$/i.test(path)) {
      // The world's and modules' own description files are not things to bring in.
      if (/^(world|module|system)\.json$/i.test(base(path))) continue
      try {
        const parsed: unknown = JSON.parse(await blob.text())
        for (const d of Array.isArray(parsed) ? parsed : [parsed]) add(d)
      } catch {
        docs.skipped++
      }
    }
  }
  for (const [, list] of levels) {
    const { values, broken } = readLevelDb(await Promise.all(list.map(async ([, b]) => new Uint8Array(await b.arrayBuffer()))), list.map(([p]) => p))
    docs.skipped += broken
    // "!journal!<id>" is a journal; "!journal.pages!<journal id>.<page id>" one of its pages.
    const top = new Map<string, Map<string, Obj>>()
    const embedded: [string, string, string, Obj][] = []
    for (const [key, value] of values) {
      const m = key.match(/^!([^!]+)!(.+)$/)
      if (!m) continue
      let d: unknown
      try {
        d = JSON.parse(decoder.decode(value))
      } catch {
        docs.skipped++
        continue
      }
      if (!isObj(d)) continue
      const [coll, field] = m[1].split('.')
      if (field) {
        const dot = m[2].indexOf('.')
        embedded.push([coll, field, m[2].slice(0, dot), d])
      } else {
        if (!top.has(coll)) top.set(coll, new Map())
        top.get(coll)!.set(m[2], d)
      }
    }
    // The pages of a journal (and notes of a scene, items of an actor, results of a table) are kept
    // apart, their ids listed on it: put them back in, in that order.
    const kids = new Map<string, Obj[]>()
    for (const [coll, field, parent, d] of embedded) {
      const k = `${coll}|${field}|${parent}`
      kids.set(k, [...(kids.get(k) ?? []), d])
    }
    for (const [coll, list] of top)
      for (const [id, d] of list) {
        for (const field of Object.keys(d)) {
          const got = kids.get(`${coll}|${field}|${id}`)
          if (!got) continue
          const byId = new Map(got.map((x) => [str(x._id), x]))
          const order = arr(d[field]).map((x) => (typeof x === 'string' ? byId.get(x) : isObj(x) ? x : undefined)).filter(isObj)
          d[field] = order.length ? order : got
        }
        const kind = COLLECTIONS[coll]
        if (kind) add(d, kind)
        else docs.skipped++
      }
  }
  return docs
}

// ---------- text ----------

/** A word the app's dice can roll ("2d6+3", "1d20 + 4"), or nothing. */
const rollable = (f: string) => {
  const t = f.replace(/\s+/g, '')
  return /^[0-9dDkKhHlL+\-*/()]+$/.test(t) && /\d*d\d/i.test(t) ? t : ''
}

/**
 * Foundry's text as the app's Markdown. Foundry writes HTML, with its own marks inside: links to other
 * things (@UUID[JournalEntry.abc]{The Inn}), dice ([[/r 1d20+5]]), Pathfinder checks and damage
 * (@Check[reflex|dc:20], @Damage[2d6[fire]]) and secret passages (<section class="secret">), which
 * become GM-only passages. A link to something brought in at the same time becomes a [[page link]].
 */
export function foundryText(html: string, nameOf: (ref: string) => string | undefined) {
  const link = (ref: string, label?: string) => {
    const name = nameOf(ref)
    if (name) return label && label.toLowerCase() !== name.toLowerCase() ? `[[${name}|${label}]]` : `[[${name}]]`
    return label || ref.split('.').pop() || ''
  }
  const marked = html
    // [[/r 1d20+5 #Stealth]]{label}, [[/roll …]], [[/gmr …]], [[1d6]]: a roll button when the app can roll it.
    .replace(/\[\[\/(?:r|roll|gmr|br|pr|sr|publicroll|gmroll|blindroll|selfroll)\s+([^\]#]*?)(?:\s*#[^\]]*)?\]\](?:\{([^}]*)\})?/gi, (_m, f: string, label?: string) => {
      const r = rollable(f)
      return r ? `\`roll:${r}\`${label ? ` (${label})` : ''}` : label || f.trim()
    })
    .replace(/\[\[([^\]/][^\]]*?)\]\](?:\{([^}]*)\})?/g, (_m, f: string, label?: string) => {
      const r = rollable(f)
      return r ? `\`roll:${r}\`` : label || f.trim()
    })
    // D&D 5e's [[/check …]], [[/save …]], [[/damage 2d6 fire]] and the like: as words.
    .replace(/\[\[\/(\w+)\s*([^\]]*)\]\](?:\{([^}]*)\})?/g, (_m, what: string, rest: string, label?: string) => {
      if (label) return label
      const dmg = /^damage$/i.test(what) ? rest.match(/^(\S+)\s*(.*)$/) : null
      if (dmg && rollable(dmg[1])) return `\`roll:${rollable(dmg[1])}\`${dmg[2] ? ` ${dmg[2]}` : ''}`
      return `${what} ${rest}`.trim()
    })
    .replace(/@UUID\[([^\]]+)\](?:\{([^}]*)\})?/g, (_m, ref: string, label?: string) => link(ref, label))
    .replace(/@(JournalEntry|JournalEntryPage|Actor|Scene|RollTable|Item|Compendium|Macro)\[([^\]]+)\](?:\{([^}]*)\})?/g, (_m, kind: string, ref: string, label?: string) =>
      link(`${kind}.${ref}`, label),
    )
    // Pathfinder's checks and damage: the words they would show.
    .replace(/@Check\[([^\]]+)\](?:\{([^}]*)\})?/g, (_m, inner: string, label?: string) => {
      if (label) return label
      const parts = inner.split('|')
      const type = (parts.find((p) => !p.includes(':')) ?? parts.find((p) => p.startsWith('type:'))?.slice(5) ?? '').replace(/-/g, ' ')
      const dc = parts.find((p) => p.startsWith('dc:'))?.slice(3)
      const basic = parts.includes('basic') ? 'basic ' : ''
      return `${dc && /^\d+$/.test(dc) ? `DC ${dc} ` : ''}${basic}${type.charAt(0).toUpperCase()}${type.slice(1)}`.trim()
    })
    .replace(/@Damage\[((?:[^[\]]|\[[^\]]*\])+)\](?:\{([^}]*)\})?/g, (_m, inner: string, label?: string) => {
      if (label) return label
      const m = inner.match(/^\(?([^[)]+)\)?(?:\[([^\]]+)\])?/)
      const r = m ? rollable(m[1]) : ''
      return r ? `\`roll:${r}\`${m?.[2] ? ` ${m[2].replace(/,/g, ' ')}` : ''}` : inner.replace(/[[\]]/g, ' ').trim()
    })
    .replace(/@Template\[([^\]]+)\](?:\{([^}]*)\})?/g, (_m, inner: string, label?: string) => {
      if (label) return label
      const t = Object.fromEntries(inner.split('|').map((p) => p.split(':') as [string, string]))
      return t.distance && t.type ? `${t.distance}-foot ${t.type}` : inner
    })
    .replace(/@Localize\[[^\]]*\]/g, '')
    // Anything else of the kind (@Embed, @Act…): its label, or nothing.
    .replace(/@[A-Z]\w*\[[^\]]*\](?:\{([^}]*)\})?/g, (_m, label?: string) => label ?? '')
  // Secret passages come out as GM-only ones; everything around them is the page's own text.
  const doc = new DOMParser().parseFromString(`<div>${marked}</div>`, 'text/html')
  const secrets: string[] = []
  for (const s of [...doc.querySelectorAll('section.secret')].reverse()) {
    if (s.parentElement?.closest('section.secret')) continue
    secrets.push(htmlToMarkdown(s.innerHTML))
    s.replaceWith(doc.createTextNode(`${secrets.length - 1}`))
  }
  const md = htmlToMarkdown(doc.body.firstElementChild?.innerHTML ?? '')
  return md
    .replace(/(\d+)/g, (_m, i: string) => (secrets[Number(i)] ? `\n\n${gmOnly(secrets[Number(i)])}\n\n` : ''))
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// ---------- the plan ----------

const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif)$/i

/** Finds the file a Foundry path names ("worlds/x/maps/cave.webp") among the files picked: the one that ends the same way, as far back as it can. */
function filer(files: Map<string, Blob>) {
  const byName = new Map<string, string[]>()
  for (const p of files.keys()) if (IMAGE.test(p)) byName.set(base(p).toLowerCase(), [...(byName.get(base(p).toLowerCase()) ?? []), p])
  return (ref: string): { name: string; blob: Blob } | undefined => {
    let path = ref.split('?')[0].replace(/\\/g, '/')
    if (!path || /^(https?:|data:)/i.test(path)) return undefined
    try {
      path = decodeURIComponent(path)
    } catch {
      /* keep it as written */
    }
    const want = path.toLowerCase().split('/').filter(Boolean)
    const list = byName.get(want[want.length - 1] ?? '')
    if (!list) return undefined
    let best = list[0]
    let score = 0
    for (const p of list) {
      const have = p.toLowerCase().split('/')
      let s = 0
      while (s < want.length && s < have.length && want[want.length - 1 - s] === have[have.length - 1 - s]) s++
      if (s > score) [best, score] = [p, s]
    }
    return { name: base(best), blob: files.get(best)! }
  }
}

/** A Foundry ownership level that lets players read a thing (Observer or Owner). */
const OBSERVER = 2

/** Turns what was read into pages and maps. */
export function planFromDocs(docs: FoundryDocs, files: Map<string, Blob>): ImportPlan {
  const file = filer(files)
  const pages: ImportedPage[] = []
  const maps: ImportedMap[] = []
  let skipped = docs.skipped
  const keyOf = (kind: string, id: string) => `foundry:${kind}:${id}`
  // A link's target, by "JournalEntry.<id>" (or a page in one, an actor, a scene, a table): its name, if it's coming in too.
  const names = new Map<string, string>()
  for (const [id, d] of docs.journal) {
    names.set(`JournalEntry.${id}`, str(d.name))
    for (const p of arr(d.pages).filter(isObj)) names.set(`JournalEntryPage.${str(p._id)}`, str(d.name))
  }
  for (const [id, d] of docs.actor) names.set(`Actor.${id}`, str(d.name))
  for (const [id, d] of docs.table) names.set(`RollTable.${id}`, str(d.name))
  const nameOf = (ref: string) => {
    const parts = ref.replace(/^Compendium\.[^.]+\.[^.]+\./, '').split('.')
    // "JournalEntry.abc.JournalEntryPage.def" names the journal; so does a page on its own.
    for (let i = 0; i + 1 < parts.length; i += 2) {
      const n = names.get(`${parts[i]}.${parts[i + 1]}`)
      if (n) return n
    }
    return names.get(`JournalEntry.${parts[parts.length - 1]}`) ?? names.get(`Actor.${parts[parts.length - 1]}`)
  }
  // The folders a thing sits in, nearest first (Foundry's "folder", or "parent" before version 10).
  const folders = (d: Obj) => {
    const out: string[] = []
    let at = str(d.folder) || str(d.parent)
    for (let i = 0; at && i < 20; i++) {
      const f = docs.folder.get(at)
      if (!f) break
      out.push(str(f.name))
      at = str(f.folder) || str(f.parent)
    }
    return out
  }
  // Journals that a map note points at: places on a map, as a rule.
  const pinned = new Set<string>()
  for (const s of docs.scene.values()) for (const n of arr(s.notes).filter(isObj)) pinned.add(str(n.entryId))

  for (const [id, d] of docs.journal) {
    const shared = (num((d.ownership as Obj | undefined)?.default) ?? num((d.permission as Obj | undefined)?.default) ?? 0) >= OBSERVER
    let image: ImportedPage['image']
    const parts: string[] = []
    const list = arr(d.pages)
      .filter(isObj)
      .sort((a, b) => (num(a.sort) ?? 0) - (num(b.sort) ?? 0))
    if (typeof d.content === 'string') parts.push(foundryText(d.content, nameOf))
    if (str(d.img)) image = file(str(d.img))
    for (const p of list) {
      const type = str(p.type) || 'text'
      const title = str(p.name)
      // A page kept from players in a journal they could read stays GM only here too.
      const own = num((p.ownership as Obj | undefined)?.default)
      const hidden = shared && own !== undefined && own >= 0 && own < OBSERVER
      let md = ''
      if (type === 'text') {
        const t = p.text as Obj | undefined
        md = num(t?.format) === 2 && str(t?.markdown) ? str(t?.markdown) : foundryText(str(t?.content), nameOf)
      } else if (type === 'image') {
        const pic = file(str(p.src))
        if (pic && !image && !hidden) image = pic
        md = str((p.image as Obj | undefined)?.caption) || (pic ? '' : `*A picture, “${title || base(str(p.src))}”, that wasn’t among the files.*`)
      } else {
        skipped++
        continue
      }
      if (!md.trim()) continue
      const heading = list.length > 1 && title && title.toLowerCase() !== str(d.name).toLowerCase() ? `## ${title}\n\n` : ''
      parts.push(hidden ? gmOnly(`${heading}${md}`) : `${heading}${md}`)
    }
    const where = folders(d)
    const guessed = guessType(...where)
    pages.push({
      key: keyOf('journal', id),
      name: str(d.name),
      type: guessed === 'lore' && pinned.has(id) ? 'location' : guessed,
      summary: '',
      body: parts.join('\n\n').trim(),
      tags: [],
      fields: [],
      partOf: where,
      image,
    })
  }

  for (const [id, d] of docs.actor) {
    const type = str(d.type).toLowerCase()
    if (!/^(character|npc|creature|monster|player|hero|adversary)$/.test(type)) {
      skipped++
      continue
    }
    try {
      const sheet = fromFoundry(d)
      const where = folders(d)
      pages.push({
        key: keyOf('actor', id),
        name: str(d.name),
        type: type === 'character' || type === 'player' || type === 'hero' ? 'pc' : 'npc',
        summary: sheet.summary,
        body: sheetSection(sheet, true),
        tags: [],
        fields: sheet.fields,
        partOf: where,
        image: file(str(d.img)) ?? file(str(((d.prototypeToken as Obj | undefined)?.texture as Obj | undefined)?.src)),
      })
    } catch {
      skipped++
    }
  }

  for (const [id, d] of docs.table) {
    const results = arr(d.results)
      .filter(isObj)
      .map((r) => {
        const [lo, hi] = arr(r.range).map((x) => num(x) ?? 0)
        const target = str(r.documentId) && names.get(`${str(r.documentCollection)}.${str(r.documentId)}`)
        const words = target ? `[[${target}]]` : htmlToMarkdown(str(r.text) || str(r.name) || str(r.description)).replace(/\s*\n\s*/g, ' ')
        return { lo, hi: hi ?? lo, words }
      })
      .filter((r) => r.words)
      .sort((a, b) => a.lo - b.lo)
    if (!results.length) {
      skipped++
      continue
    }
    const die = rollable(str(d.formula))
    pages.push({
      key: keyOf('table', id),
      name: str(d.name),
      type: 'table',
      summary: '',
      body: foundryText(str(d.description), nameOf),
      tags: [],
      fields: [],
      partOf: folders(d),
      entries: results.map((r) => (die ? `${r.lo === r.hi ? r.lo : `${r.lo}-${r.hi}`}: ${r.words}` : r.words)),
      ...(die ? { table: { tableDie: die } } : {}),
    })
  }

  for (const [id, d] of docs.scene) {
    const map = sceneMap(d, keyOf, (jid) => (docs.journal.has(jid) ? keyOf('journal', jid) : undefined), (jid) => str(docs.journal.get(jid)?.name))
    if (!map) {
      skipped++
      continue
    }
    map.key = keyOf('scene', id)
    const pic = map.missing ? file(map.missing) : undefined
    if (pic) {
      map.image = pic
      delete map.missing
    }
    maps.push(map)
  }

  return { source: 'Foundry VTT', pages, maps, skipped }
}

/**
 * A scene as a map: its picture (by its path in Foundry, until the file is found), its map notes as
 * pins where they stand on the picture, and its squares. Foundry puts the scene in the middle of a
 * padded canvas, its picture at the scene's own size and shifted by the picture's offset; the notes
 * are on the canvas. Places on the picture are kept as fractions of it (0 to 1 across and down), so
 * they fit whatever size the picture turns out to be.
 */
function sceneMap(d: Obj, keyOf: (kind: string, id: string) => string, journalKey: (id: string) => string | undefined, journalName: (id: string) => string): ImportedMap | undefined {
  const bg = isObj(d.background) ? d.background : undefined
  const src = str(bg?.src) || str(d.img)
  if (!src || /\.(webm|mp4|m4v|ogv)$/i.test(src)) return undefined
  const width = num(d.width)
  const height = num(d.height)
  if (!width || !height) return undefined
  const grid = isObj(d.grid) ? d.grid : undefined
  const size = num(grid?.size) ?? num(d.grid) ?? 100
  const padding = Math.max(0, Math.min(0.5, num(d.padding) ?? 0.25))
  const sceneX = Math.ceil((width * padding) / size) * size + (num(bg?.offsetX) ?? num(d.shiftX) ?? 0)
  const sceneY = Math.ceil((height * padding) / size) * size + (num(bg?.offsetY) ?? num(d.shiftY) ?? 0)
  const pins: ImportedMap['pins'] = []
  for (const n of arr(d.notes).filter(isObj)) {
    const x = num(n.x)
    const y = num(n.y)
    if (x === undefined || y === undefined) continue
    const across = (x - sceneX) / width
    const down = (y - sceneY) / height
    if (across < 0 || across > 1 || down < 0 || down > 1) continue
    const entry = str(n.entryId)
    const label = str(n.text) || journalName(entry) || 'Note'
    pins.push({ across, down, label, page: entry ? journalKey(entry) : undefined })
  }
  // Square grids only (Foundry's type 1, or a number before version 10); a hex grid is left out.
  const type = num(grid?.type) ?? num(d.gridType) ?? 1
  const unit = str(grid?.units) || str(d.gridUnits)
  const feet = num(grid?.distance) ?? num(d.gridDistance)
  return {
    key: keyOf('scene', str(d._id)),
    name: str(d.navName) || str(d.name),
    missing: src,
    pins,
    ...(type === 1
      ? {
          grid: {
            across: size / width,
            // Where the lines start on the picture: the canvas's lines fall on whole squares from its corner.
            left: (((-sceneX % size) + size) % size) / width,
            top: (((-sceneY % size) + size) % size) / height,
            ...(feet && /^(ft|feet|foot)\.?$/i.test(unit) ? { feet } : {}),
          },
        }
      : {}),
  }
}

/** Reads the files and plans the import. */
export async function planFoundry(files: Map<string, Blob>): Promise<ImportPlan> {
  return planFromDocs(await readFoundry(files), files)
}
