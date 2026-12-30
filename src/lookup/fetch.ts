import type { EntityType } from '../db'
import { htmlToMarkdown } from '../importers'
import type { LookupSource } from './sources'
import { fashionAddress, readFashion } from './fashionSearch'

/**
 * Asking the sources in sources.ts, straight from the browser (each allows it: Open5e for everyone,
 * MediaWiki when asked with origin=*), or reading the rules that come with the app. Nothing here is saved; the Look it up screen turns what's
 * found into a page only when the GM says so.
 */

/** One search result. */
export interface Hit {
  source: LookupSource
  title: string
  /** "Spell", "Monster", "Wiki article". */
  kind: string
  /** A line of the text, to tell results apart. */
  snippet: string
  /** Open5e sends everything with the search (and the app's own rules are all here), so there's nothing more to fetch. */
  raw?: Record<string, unknown>
  /** Open5e: which of its lists it came from ("creatures"), and whether only its name came with the search (so it's fetched when opened). */
  path?: string
  lean?: boolean
  bundled?: BundledEntry
  /** The page type it most likely becomes. */
  type: EntityType
  /** A result that is only ever a link to its own site (the Fashion History Timeline): its address, and a small picture shown from there. */
  url?: string
  thumb?: string
}

/** What's found, ready to become a page. */
export interface Found {
  title: string
  summary: string
  /** Markdown, without the credit line. */
  body: string
  fields: { key: string; value: string }[]
  type: EntityType
  /** Where it came from, and the licence, as a Markdown line to keep under the text. */
  credit: string
  /** The article's own address, to open in a new tab. */
  url: string
}

export class LookupError extends Error {}

const TIMEOUT = 15_000

async function getJson(url: string): Promise<unknown> {
  let res: Response
  try {
    res = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT),
      credentials: 'omit',
    })
  } catch {
    throw new LookupError('offline')
  }
  if (res.status === 404) throw new LookupError('missing')
  if (!res.ok) throw new LookupError(`status ${res.status}`)
  try {
    return await res.json()
  } catch {
    throw new LookupError('not json')
  }
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')
/** Wikis keep invisible joiners and spaces in their text (after "(pronounced AB-sah-lahm)" on PathfinderWiki); they only get in the way in a page. */
const unseen = (s: string) => s.replace(/[\u200b-\u200d\u2060\ufeff]/g, '')
const plain = (html: string) => unseen(new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '').replace(/\s+/g, ' ').trim()
/** The opening sentence or so, for a page's one-line summary. */
const firstLine = (md: string) => {
  const text = md
    .replace(/^#+ .*$/gm, '')
    .replace(/[*_`>|]/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  const sentence = text.match(/^.{20,200}?[.!?](\s|$)/)?.[0] ?? text.slice(0, 160)
  return sentence.trim()
}

/**
 * An entry of the rules that come with the app, in a line. Pathfinder's and Starfinder's open with a line
 * saying what the thing is ("**Creature -1** · Small, Goblin, Humanoid") and then lists of numbers. That
 * line is the summary, with the first sentence of what it does unless it is a creature: never the numbers
 * run on after it and cut mid-word (WORLDBUILDING-8).
 */
export const bundledLine = (e: Pick<BundledEntry, 'k' | 'b'>) => {
  const [head, ...rest] = e.b.split('\n')
  if (!/^\*\*[^*]+\*\*( · .+)?$/.test(head)) return firstLine(e.b)
  const what = head.replace(/\*/g, '')
  if (/^(creature|hazard)$/i.test(e.k)) return what
  const said = firstLine(rest.filter((l) => !/^(- |---|\*\*[^*]+\*\*)/.test(l)).join('\n'))
  const whole = !said || /[.!?]$/.test(said) || said.length < 160 ? said : `${said.replace(/\s+\S*$/, '')}…`
  // The bare kind ("Condition") is said beside it already.
  return what.toLowerCase() === e.k.toLowerCase() ? whole || what : [what, whole].filter(Boolean).join('. ')
}

// ---------- Open5e (the D&D SRDs) ----------

const OPEN5E = 'https://api.open5e.com/v2'

/**
 * The kinds of thing Open5e keeps, what to call them and the page type each becomes. `lean`: Open5e
 * ignores the name in its search for these and sends every one whole (the classes are 100 KB and
 * take seconds), so the search asks only for names and the one picked is fetched when it's opened.
 * `shared`: kept once for every book (the conditions, in a book called "core", which also ignores the
 * name), with each book's own words under `descriptions`: all of them come, and this book's words
 * are the text.
 */
const OPEN5E_KINDS: { path: string; kind: string; type: EntityType; lean?: string; shared?: boolean }[] = [
  { path: 'spells', kind: 'Spell', type: 'lore' },
  { path: 'creatures', kind: 'Monster', type: 'npc' },
  { path: 'items', kind: 'Item', type: 'item' },
  { path: 'magicitems', kind: 'Magic item', type: 'item' },
  { path: 'conditions', kind: 'Condition', type: 'lore', shared: true },
  { path: 'feats', kind: 'Feat', type: 'lore' },
  { path: 'species', kind: 'Species', type: 'lore' },
  { path: 'classes', kind: 'Class', type: 'lore', lean: 'key,name,subclass_of,document' },
  { path: 'backgrounds', kind: 'Background', type: 'lore' },
  { path: 'rules', kind: 'Rule', type: 'lore' },
]

const SRD_CREDIT: Record<string, string> = {
  'srd-2014':
    'This work includes material taken from the System Reference Document 5.1 (“SRD 5.1”) by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.',
  'srd-2024':
    'This work includes material from the System Reference Document 5.2 (“SRD 5.2”) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.',
}

const docKey = (o: Obj) => {
  const d = o.document
  if (isObj(d)) return str(d.key) || str(d.slug)
  return str(d).replace(/\/$/, '').split('/').pop() ?? str(o.document__slug)
}

/** A shared entry with this book's own words as its text, or nothing when the book doesn't have it (Bloodied is only in Level Up). */
function inBook(o: Obj, doc: string): Obj | undefined {
  const words = (Array.isArray(o.descriptions) ? o.descriptions.filter(isObj) : []).find((d) => docKey({ document: d.document }) === doc)
  if (!words || !str(words.desc)) return undefined
  const { descriptions: _all, icon: _icon, ...rest } = o
  return { ...rest, desc: str(words.desc) }
}

/** Exact names first, then the rest in the order of the kinds above, each one once. */
function arrange(lists: Hit[][], lower: string) {
  const seen = new Set<string>()
  return lists
    .flat()
    // The same name can be two things (Shield the spell and Shield the armour); each kind keeps its own.
    .filter((h) => {
      const id = `${h.kind}:${h.title.toLowerCase()}`
      return seen.has(id) ? false : (seen.add(id), true)
    })
    .sort((a, b) => Number(b.title.toLowerCase() === lower) - Number(a.title.toLowerCase() === lower))
}

/** A line to tell a result apart when Open5e sends no description (monsters, classes). */
function open5eSnippet(path: string, o: Obj) {
  if (path === 'creatures') {
    const cr = typeof o.challenge_rating === 'number' ? `, CR ${crText(o.challenge_rating)}` : ''
    return `${[nameOf(o.size), nameOf(o.type)].filter(Boolean).join(' ')}${cr}`
  }
  if (path === 'classes' && o.subclass_of) return `Subclass of ${nameOf(o.subclass_of) || titleFromKey(str(o.subclass_of))}`
  return firstLine(str(o.desc))
}
/** "srd-2024_wizard" or ".../classes/srd-2024_wizard/" as "Wizard". */
const titleFromKey = (key: string) =>
  (key.replace(/\/$/, '').split('/').pop() ?? '')
    .replace(/^[^_]*_/, '')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())

/** Asks for every kind at once; `onSome` hears the results so far as each kind answers, so the quick ones show while the slow ones are still coming. */
async function searchOpen5e(source: LookupSource, words: string, onSome?: (hits: Hit[]) => void, only?: RegExp): Promise<Hit[]> {
  const doc = source.document!
  const lower = words.toLowerCase()
  let failures = 0
  const kinds = OPEN5E_KINDS.filter((k) => !only || only.test(k.kind))
  if (!kinds.length) return []
  const lists: Hit[][] = kinds.map(() => [])
  await Promise.all(
    kinds.map(async (k, i) => {
      try {
        const ask = k.shared ? 'limit=100' : `document__key__in=${doc}&${k.lean ? `fields=${k.lean}&limit=100` : 'limit=10'}`
        const data = await getJson(`${OPEN5E}/${k.path}/?name__icontains=${encodeURIComponent(words)}&${ask}&format=json`)
        const results = isObj(data) && Array.isArray(data.results) ? data.results.filter(isObj) : []
        lists[i] = results
          .map((o) => (k.shared ? inBook(o, doc) : o))
          .filter((o): o is Obj => !!o && str(o.name).toLowerCase().includes(lower) && (k.shared || !o.document || !docKey(o) || docKey(o) === doc))
          .slice(0, 10)
          .map<Hit>((o) => ({
            source,
            title: str(o.name),
            kind: k.path === 'classes' && o.subclass_of ? 'Subclass' : k.kind,
            snippet: open5eSnippet(k.path, o),
            raw: o,
            path: k.path,
            lean: !!k.lean,
            type: k.type,
          }))
        if (lists[i].length) onSome?.(arrange(lists, lower))
      } catch (e) {
        // A kind this version of the API doesn't have is fine; every kind failing means it's unreachable.
        if (!(e instanceof LookupError && e.message === 'missing')) failures++
      }
    }),
  )
  if (failures === kinds.length) throw new LookupError('offline')
  return arrange(lists, lower)
}

const human = (key: string) =>
  key
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (c) => c.toUpperCase())
    .replace(/\bAc\b/, 'AC')
    .replace(/\bHp\b/, 'HP')
/** Parts of an Open5e entry that are about the API or its sums, not the thing itself. */
const OPEN5E_SKIP = new Set([
  'key',
  'url',
  'name',
  'desc',
  'document',
  'slug',
  'page',
  'page_no',
  'highlighted',
  'parent',
  'children',
  'ruleset',
  'illustration',
  'v2_converted_path',
  'crossreferences',
  'index',
  'initialHeaderLevel',
  'order',
  'has_prerequisite',
  'is_subspecies',
  'casting_options',
  'creaturesets',
])
/** Text that reads as part of the description however short it is, with the heading it gets. */
const PROSE = new Map([
  ['higher_level', 'At higher levels'],
  ['benefits', 'Benefits'],
  ['description', 'Description'],
  ['flavor', 'Flavour'],
  ['notes', 'Notes'],
])
const nameOf = (v: unknown) => (isObj(v) ? str(v.name) || str(v.as_string) : str(v))
const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase())
const signed = (n: number) => (n >= 0 ? `+${n}` : `-${Math.abs(n)}`)
/** A challenge rating as written in a stat block: 1/8, 1/4, 1/2, then whole numbers. */
const crText = (n: number) => (n === 0.125 ? '1/8' : n === 0.25 ? '1/4' : n === 0.5 ? '1/2' : String(n))
/** "15.00" as 15, and nothing for nought. */
const amount = (v: unknown) => {
  const n = typeof v === 'number' ? v : parseFloat(str(v))
  return Number.isFinite(n) && n > 0 ? String(Math.round(n * 100) / 100) : ''
}
const list = (v: unknown) => (Array.isArray(v) ? v.map(nameOf).filter(Boolean) : [])

/** A list of named things with text ("Nimble Escape. The goblin can…"), or plain points when they have no names. */
const namedText = (items: unknown[], label = (x: Obj) => str(x.name)) =>
  items
    .filter(isObj)
    .map((x) => (label(x) ? `**${label(x)}.** ${str(x.desc)}` : `- ${str(x.desc)}`))
    .join('\n\n')

/** An Open5e entry with no stat block of its own: short values become details, long ones and lists of named things become sections. */
function genericOpen5e(o: Obj, fields: Found['fields'], parts: string[]) {
  for (const [k, v] of Object.entries(o)) {
    if (OPEN5E_SKIP.has(k) || k.startsWith('document') || k.endsWith('_all') || v === null || v === undefined || v === '' || v === false) continue
    const key = human(k)
    if (typeof v === 'string' && PROSE.has(k)) parts.push(`### ${PROSE.get(k)}\n\n${v}`)
    else if (typeof v === 'number') fields.push({ key, value: String(v) })
    else if (v === true) fields.push({ key, value: 'Yes' })
    else if (typeof v === 'string') {
      if (/^https?:\/\//.test(v)) continue
      if (v.length <= 80 && !v.includes('\n')) fields.push({ key, value: v })
      else parts.push(`### ${key}\n\n${v}`)
    } else if (Array.isArray(v)) {
      if (!v.length) continue
      if (v.every((x) => isObj(x) && x.desc)) parts.push(`### ${PROSE.get(k) ?? key}\n\n${namedText(v)}`)
      else {
        const names = v.map(nameOf).filter(Boolean)
        if (names.length && names.join(', ').length <= 120) fields.push({ key, value: names.join(', ') })
        else if (names.length) parts.push(`### ${key}\n\n${names.map((x) => `- ${x}`).join('\n')}`)
      }
    } else if (isObj(v)) {
      if (nameOf(v)) fields.push({ key, value: nameOf(v) })
      else {
        // A set of numbers, like ability scores or speeds: "Strength 10, Dexterity 14".
        const pairs = Object.entries(v).filter(([, x]) => typeof x === 'number' || (typeof x === 'string' && x && x.length < 40))
        if (pairs.length && pairs.length <= 12)
          fields.push({
            key,
            value: pairs.map(([a, b]) => `${human(a)} ${b}`).join(', '),
          })
      }
    }
  }
}

const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma']
const ACTION_GROUPS: [string, string][] = [
  ['ACTION', 'Actions'],
  ['BONUS_ACTION', 'Bonus actions'],
  ['REACTION', 'Reactions'],
  ['LEGENDARY_ACTION', 'Legendary actions'],
  ['LAIR_ACTION', 'Lair actions'],
]

/** "Fire Breath (Recharge 5–6)", "Spellcasting (3/Day)". */
function actionName(a: Obj) {
  const u = isObj(a.usage_limits) ? a.usage_limits : undefined
  const p = u ? Number(u.param) : NaN
  let extra = ''
  if (u?.type === 'RECHARGE_ON_ROLL' && p) extra = p >= 6 ? ' (Recharge 6)' : ` (Recharge ${p}–6)`
  else if (u?.type === 'PER_DAY' && p) extra = ` (${p}/Day)`
  else if (u?.type === 'RECHARGE_AFTER_REST') extra = ' (Recharge after a Short or Long Rest)'
  const cost = Number(a.legendary_action_cost)
  if (a.action_type === 'LEGENDARY_ACTION' && cost > 1) extra += ` (Costs ${cost} Actions)`
  return `${str(a.name)}${extra}`
}

/** A monster as a stat block: the numbers as details (named as the NPC sheet names them, so the combat list reads AC and HP), the traits and actions as text. */
function creature(o: Obj, fields: Found['fields'], parts: string[]) {
  const add = (key: string, value: string) => value && fields.push({ key, value })
  add('Type', [nameOf(o.size), nameOf(o.type)].filter(Boolean).join(' '))
  add('Alignment', cap(str(o.alignment)))
  if (typeof o.armor_class === 'number') add('AC', `${o.armor_class}${str(o.armor_detail) ? ` (${str(o.armor_detail)})` : ''}`)
  if (typeof o.hit_points === 'number') add('HP', `${o.hit_points}${str(o.hit_dice) ? ` (${str(o.hit_dice)})` : ''}`)
  if (isObj(o.speed)) {
    const unit = str(o.speed.unit) === 'feet' || !str(o.speed.unit) ? 'ft.' : str(o.speed.unit)
    const ways = Object.entries(o.speed)
      .filter(([k, v]) => k !== 'unit' && typeof v === 'number' && v > 0)
      .sort(([a], [b]) => Number(b === 'walk') - Number(a === 'walk'))
      .map(([k, v]) => `${k === 'walk' ? '' : `${k} `}${v} ${unit}${k === 'fly' && o.speed && (o.speed as Obj).hover ? ' (hover)' : ''}`)
    add('Speed', ways.join(', '))
  }
  if (typeof o.initiative_bonus === 'number') add('Initiative', signed(o.initiative_bonus))
  const scores = isObj(o.ability_scores) ? o.ability_scores : {}
  // The modifiers as sent, else worked out from the scores, so a save is never taken for a proficient one by mistake.
  const sent = isObj(o.modifiers) ? o.modifiers : {}
  const mods: Obj = Object.fromEntries(
    ABILITIES.map((a) => [a, typeof sent[a] === 'number' ? sent[a] : typeof scores[a] === 'number' ? Math.floor(((scores[a] as number) - 10) / 2) : undefined]),
  )
  for (const a of ABILITIES)
    if (typeof scores[a] === 'number') add(cap(a.slice(0, 3)), `${scores[a]}${typeof mods[a] === 'number' ? ` (${signed(mods[a] as number)})` : ''}`)
  // Saves the creature is better at than its ability alone (the 2024 rules list all six; the 2014 ones only these).
  const saves = isObj(o.saving_throws) ? o.saving_throws : {}
  add(
    'Saving throws',
    ABILITIES.filter((a) => typeof saves[a] === 'number' && saves[a] !== mods[a])
      .map((a) => `${cap(a.slice(0, 3))} ${signed(saves[a] as number)}`)
      .join(', '),
  )
  const skills = isObj(o.skill_bonuses) ? o.skill_bonuses : {}
  add(
    'Skills',
    Object.entries(skills)
      .filter(([, v]) => typeof v === 'number')
      .map(([k, v]) => `${human(k).replace(/ (?!of\b)(\w)/g, (_, c: string) => ` ${c.toUpperCase()}`)} ${signed(v as number)}`)
      .join(', '),
  )
  const ri = isObj(o.resistances_and_immunities) ? o.resistances_and_immunities : {}
  add('Damage vulnerabilities', str(ri.damage_vulnerabilities_display))
  add('Damage resistances', str(ri.damage_resistances_display))
  add('Damage immunities', str(ri.damage_immunities_display))
  add('Condition immunities', str(ri.condition_immunities_display))
  add(
    'Senses',
    ['blindsight', 'darkvision', 'tremorsense', 'truesight']
      .filter((s) => typeof o[`${s}_range`] === 'number' && (o[`${s}_range`] as number) > 0)
      .map((s) => `${s} ${o[`${s}_range`]} ft.`)
      .join(', '),
  )
  if (typeof o.passive_perception === 'number') add('Passive Perception', String(o.passive_perception))
  add('Languages', nameOf(o.languages) || (o.languages ? '—' : ''))
  if (typeof o.challenge_rating === 'number') add('CR', crText(o.challenge_rating))
  if (typeof o.experience_points === 'number' && o.experience_points > 0) add('XP', o.experience_points.toLocaleString('en'))
  if (typeof o.proficiency_bonus === 'number') add('Proficiency bonus', signed(o.proficiency_bonus))

  if (Array.isArray(o.traits) && o.traits.length) parts.push(`### Traits\n\n${namedText(o.traits)}`)
  const actions = (Array.isArray(o.actions) ? o.actions.filter(isObj) : []).sort((a, b) => (Number(a.order_in_statblock) || 0) - (Number(b.order_in_statblock) || 0))
  for (const [type, heading] of ACTION_GROUPS) {
    const these = actions.filter((a) => (a.action_type ?? 'ACTION') === type || (type === 'ACTION' && !ACTION_GROUPS.some(([t]) => t === a.action_type)))
    if (these.length) parts.push(`### ${heading}\n\n${namedText(these, actionName)}`)
  }
  const places = list(o.environments)
  if (places.length) parts.push(`### Where it’s found\n\n${places.join(', ')}`)
}

/** "action" as "Action", "1minute" as "1 minute". */
const words5e = (s: string) => cap(s.replace(/_/g, ' ').replace(/(\d)([a-z])/gi, '$1 $2').replace(/bonusaction/i, 'bonus action'))

function spell(o: Obj, fields: Found['fields'], parts: string[]) {
  const add = (key: string, value: string) => value && fields.push({ key, value })
  if (typeof o.level === 'number') add('Level', o.level === 0 ? 'Cantrip' : String(o.level))
  add('School', nameOf(o.school))
  add('Casting time', `${words5e(str(o.casting_time))}${o.ritual ? ' or ritual' : ''}${str(o.reaction_condition) ? `, ${str(o.reaction_condition)}` : ''}`.replace(/^ or ritual$/, 'Ritual'))
  add('Range', str(o.range_text) || (typeof o.range === 'number' && o.range > 0 ? `${o.range} ${str(o.range_unit)}`.trim() : ''))
  const parts5e = [o.verbal && 'V', o.somatic && 'S', o.material && `M${str(o.material_specified) ? ` (${str(o.material_specified)}${o.material_consumed && !/consume/i.test(str(o.material_specified)) ? ', which the spell consumes' : ''})` : ''}`].filter(Boolean)
  add('Components', parts5e.join(', '))
  add('Duration', o.concentration ? `Concentration, up to ${str(o.duration)}` : cap(str(o.duration)))
  add('Classes', list(o.classes).join(', '))
  add('Saving throw', cap(str(o.saving_throw_ability)))
  if (o.attack_roll) add('Attack roll', 'Yes')
  const types = Array.isArray(o.damage_types) ? o.damage_types.map(nameOf).filter(Boolean) : []
  add('Damage', str(o.damage_roll) ? `${str(o.damage_roll)}${types.length ? ` ${types.join(' or ')}` : ''}` : '')
  if (typeof o.shape_size === 'number' && o.shape_size > 0 && str(o.shape_type)) {
    const unit = str(o.shape_size_unit) === 'feet' || !str(o.shape_size_unit) ? 'foot' : str(o.shape_size_unit).replace(/s$/, '')
    add('Area', `${o.shape_size}-${unit} ${str(o.shape_type)}`)
  }
  if (str(o.higher_level)) parts.push(`### At higher levels\n\n${str(o.higher_level)}`)
}

/** Gear: what it costs and weighs, and for a weapon or armour what it does. */
function item(o: Obj, fields: Found['fields']) {
  const add = (key: string, value: string) => value && fields.push({ key, value })
  add('Category', nameOf(o.category))
  add('Rarity', nameOf(o.rarity))
  if (o.requires_attunement) add('Attunement', `Requires attunement${str(o.attunement_detail) ? ` ${str(o.attunement_detail)}` : ''}`)
  if (amount(o.cost)) add('Cost', `${amount(o.cost)} gp`)
  if (amount(o.weight)) add('Weight', `${amount(o.weight)} ${str(o.weight_unit) || 'lb'}`)
  if (isObj(o.weapon)) {
    const w = o.weapon
    add('Damage', `${str(w.damage_dice)} ${nameOf(w.damage_type).toLowerCase()}`.trim())
    const props = (Array.isArray(w.properties) ? w.properties.filter(isObj) : []).map((p) => ({
      name: nameOf(p.property),
      mastery: isObj(p.property) && p.property.type === 'Mastery',
      detail: str(p.detail),
    }))
    add('Properties', props.filter((p) => !p.mastery && p.name).map((p) => (p.detail ? `${p.name} (${p.detail})` : p.name)).join(', '))
    add('Mastery', props.filter((p) => p.mastery).map((p) => p.name).join(', '))
  }
  if (isObj(o.armor)) {
    const a = o.armor
    add('Armour', cap(str(a.category)))
    add('AC', str(a.ac_display) || (typeof a.ac_base === 'number' ? String(a.ac_base) : ''))
    if (typeof a.strength_score_required === 'number' && a.strength_score_required > 0) add('Strength needed', String(a.strength_score_required))
    if (a.grants_stealth_disadvantage) add('Stealth', 'Disadvantage')
  }
}

/** A class: its hit points and saves as details, its features in the order they're gained. */
function klass(o: Obj, fields: Found['fields'], parts: string[]) {
  const add = (key: string, value: string) => value && fields.push({ key, value })
  if (o.subclass_of) add('Subclass of', nameOf(o.subclass_of) || titleFromKey(str(o.subclass_of)))
  const hp = isObj(o.hit_points) ? o.hit_points : {}
  add('Hit die', str(hp.hit_dice || o.hit_dice).toLowerCase())
  add('HP at 1st level', str(hp.hit_points_at_1st_level))
  add('HP after 1st level', str(hp.hit_points_at_higher_levels))
  add('Saving throws', list(o.saving_throws).join(', '))
  add('Primary abilities', list(o.primary_abilities).join(', '))
  if (str(o.caster_type) && str(o.caster_type) !== 'NONE') add('Spellcasting', `${cap(str(o.caster_type).toLowerCase())} caster`)
  const first = (f: Obj) => Math.min(...(Array.isArray(f.gained_at) ? f.gained_at.filter(isObj).map((g) => Number(g.level) || 99) : []), 99)
  const features = (Array.isArray(o.features) ? o.features.filter(isObj) : [])
    .filter((f) => f.feature_type !== 'CLASS_TABLE_DATA' && str(f.desc))
    .sort((a, b) => first(a) - first(b) || str(a.name).localeCompare(str(b.name)))
  if (features.length) parts.push(`### Features\n\n${namedText(features, (f) => (first(f) < 99 ? `${str(f.name)} (level ${first(f)})` : str(f.name)))}`)
}

/** An Open5e entry as a page. A class found by its name alone is fetched whole first. */
async function readOpen5e(hit: Hit): Promise<Found> {
  let o = hit.raw ?? {}
  if (hit.lean && str(o.key)) {
    const whole = await getJson(`${OPEN5E}/${hit.path}/${encodeURIComponent(str(o.key))}/?format=json`)
    if (!isObj(whole)) throw new LookupError('missing')
    o = whole
  }
  const fields: Found['fields'] = []
  const parts: string[] = [str(o.desc)]
  if (hit.path === 'creatures') creature(o, fields, parts)
  else if (hit.path === 'spells') spell(o, fields, parts)
  else if (hit.path === 'items' || hit.path === 'magicitems') item(o, fields)
  else if (hit.path === 'classes') klass(o, fields, parts)
  else genericOpen5e(o, fields, parts)
  const doc = hit.source.document!
  return {
    title: hit.title,
    summary: firstLine(str(o.desc)) || hit.snippet || `${hit.kind} from the ${hit.source.name}.`,
    body: parts.filter(Boolean).join('\n\n'),
    fields: fields.slice(0, 40),
    type: hit.type,
    credit: `*${hit.kind} from the [${hit.source.name}](https://open5e.com) (via Open5e). ${SRD_CREDIT[doc] ?? ''}*`,
    url: 'https://open5e.com',
  }
}

// ---------- MediaWiki (Fandom and other fan wikis) ----------

interface WikiInfo {
  api: string
  /** "https://forgottenrealms.fandom.com/wiki/$1" */
  articles: string
  licence?: { name: string; url: string }
}
const wikiInfo = new Map<string, Promise<WikiInfo>>()

/** Finds the wiki's API (the first address that answers) and reads its licence. Remembered for the visit. */
function infoFor(source: LookupSource): Promise<WikiInfo> {
  const known = wikiInfo.get(source.id)
  if (known) return known
  const p = (async () => {
    let lastError: unknown
    for (const api of source.apis ?? []) {
      try {
        const data = await getJson(`${api}?action=query&meta=siteinfo&siprop=general%7Crightsinfo&format=json&formatversion=2&origin=*`)
        const general = isObj(data) && isObj(data.query) && isObj(data.query.general) ? data.query.general : undefined
        if (!general) continue
        const rights = isObj(data) && isObj(data.query) && isObj(data.query.rightsinfo) ? data.query.rightsinfo : {}
        const server = str(general.server).replace(/^\/\//, 'https://')
        return {
          api,
          articles: server && str(general.articlepath) ? server + str(general.articlepath) : '',
          licence: str(rights.text)
            ? {
                name: str(rights.text),
                url: str(rights.url).replace(/^\/\//, 'https://'),
              }
            : undefined,
        }
      } catch (e) {
        lastError = e
      }
    }
    throw lastError instanceof LookupError ? lastError : new LookupError('offline')
  })()
  wikiInfo.set(source.id, p)
  p.catch(() => wikiInfo.delete(source.id))
  return p
}

/**
 * The articles that match, best first, each with its opening line to tell them apart. Fandom's search
 * sends no snippet at all and PathfinderWiki's starts with the article's references, so the line comes
 * from the article itself: Fandom's own description of it, or the start of its text (TextExtracts on
 * other wikis). A wiki that has neither only warns and the result just has no line.
 */
async function searchWiki(source: LookupSource, words: string): Promise<Hit[]> {
  const { api } = await infoFor(source)
  const data = await getJson(
    `${api}?action=query&generator=search&gsrsearch=${encodeURIComponent(words)}&gsrlimit=12&prop=pageprops%7Cextracts&ppprop=fandomdescription&exintro=1&explaintext=1&exsentences=2&exlimit=12&format=json&formatversion=2&origin=*`,
  )
  const pages = isObj(data) && isObj(data.query) && Array.isArray(data.query.pages) ? data.query.pages.filter(isObj) : []
  return pages
    .sort((a, b) => (Number(a.index) || 0) - (Number(b.index) || 0))
    .map((p) => ({
      source,
      title: str(p.title),
      kind: 'Wiki article',
      snippet: openingLine(str(isObj(p.pageprops) ? p.pageprops.fandomdescription : '') || str(p.extract)),
      type: 'lore' as EntityType,
    }))
    .filter((h) => h.title)
}

/** An article's opening as one short line: without notes like "[11]" or "[note 1]", and past any "See also" or "This article is about…" lines above it. */
export function openingLine(text: string) {
  const lines = unseen(text)
    .replace(/\[(?:\d+|note \d+|[a-z])\]/gi, '')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l && !/^(🔀|for other (meanings|uses)|for the\b.*\bsee\b|see also\b|main article\b|not to be confused\b|you might also\b|this (is an )?(article|page) (is )?(about|covers)\b|.*\(disambiguation)/i.test(l))
  const line = lines[0] ?? ''
  return line.length <= 180 ? line : `${line.slice(0, 180).replace(/\s+\S*$/, '')}…`
}

/** Bits of a wiki page that don't belong in a GM's notes: boxes, navigation, references, pictures, tables. */
const WIKI_JUNK = [
  '.portable-infobox',
  'aside',
  '.infobox',
  '.navbox',
  '.reference',
  'sup',
  '.references',
  '.mw-references-wrap',
  '.mw-editsection',
  '#toc',
  '.toc',
  'figure',
  '.thumb',
  '.gallery',
  '.wikia-gallery',
  '.noprint',
  '.metadata',
  '.ambox',
  '.dablink',
  '.hatnote',
  '.notice',
  '.mw-empty-elt',
  'style',
  'script',
  'table',
  // The wiki's own error messages ("Cite error: <ref> tags exist for a group named…").
  '.error',
  '.mw-ext-cite-error',
].join(',')
/** Sections at the end of an article that are lists of sources, not the thing itself. */
const WIKI_TAIL = /^(references|notes|external links|see also|gallery|appearances|further reading|sources|connections|footnotes|bibliography|trivia)$/i

/** An infobox value on one line: a list's items and line breaks become commas, never two together ("Sword Coast North,, northwest Faerûn"). */
const tidyValue = (text: string) =>
  unseen(text)
    .replace(/\s+/g, ' ')
    .replace(/\s+,/g, ',')
    .replace(/,(\s*,)+/g, ',')
    .replace(/^[\s,]+|[\s,]+$/g, '')
    .trim()

/** The infobox's rows (Fandom's portable infoboxes and the classic table kind) as details. */
function infoboxFields(root: Element) {
  const out: Found['fields'] = []
  for (const row of root.querySelectorAll('.portable-infobox .pi-data')) {
    const key = row.querySelector('.pi-data-label')?.textContent?.replace(/\s+/g, ' ').trim()
    const valueEl = row.querySelector('.pi-data-value')
    valueEl?.querySelectorAll('sup, .reference, .error, .mw-ext-cite-error').forEach((x) => x.remove())
    valueEl?.querySelectorAll('br, li').forEach((x) => x.after(', '))
    const value = tidyValue(valueEl?.textContent ?? '')
    if (key && value && value.length <= 160) out.push({ key, value })
  }
  for (const row of root.querySelectorAll('table.infobox tr')) {
    const th = row.querySelector('th')
    const td = row.querySelector('td')
    td?.querySelectorAll('sup, .reference, .error, .mw-ext-cite-error').forEach((x) => x.remove())
    const key = th?.textContent?.replace(/\s+/g, ' ').trim()
    const value = tidyValue(td?.textContent ?? '')
    if (key && value && value.length <= 160) out.push({ key, value })
  }
  const seen = new Set<string>()
  return out.filter((f) => (seen.has(f.key.toLowerCase()) ? false : (seen.add(f.key.toLowerCase()), true))).slice(0, 20)
}

/** A guess at the page type from the infobox. */
function wikiType(fields: Found['fields']): EntityType {
  const keys = fields.map((f) => f.key.toLowerCase()).join('|')
  if (/portfolio|domains|worshipers|holy symbol|symbol|divine rank/.test(keys)) return 'deity'
  if (/population|capital|region|climate|demonym|location|terrain/.test(keys)) return 'location'
  if (/headquarters|leader|members|founded|base of operations/.test(keys)) return 'faction'
  if (/gender|born|died|race|species|occupation|class|age|clan/.test(keys)) return 'npc'
  return 'lore'
}

const MAX_BODY = 60_000

async function readWiki(hit: Hit, whole: boolean): Promise<Found> {
  const info = await infoFor(hit.source)
  const data = await getJson(
    `${info.api}?action=parse&page=${encodeURIComponent(hit.title)}&prop=text%7Cdisplaytitle&redirects=1&disableeditsection=1&disabletoc=1&format=json&formatversion=2&origin=*${whole ? '' : '&section=0'}`,
  )
  const parse = isObj(data) && isObj(data.parse) ? data.parse : undefined
  if (!parse) throw new LookupError('missing')
  const title = plain(str(parse.displaytitle)) || str(parse.title) || hit.title
  const root = new DOMParser().parseFromString(str(parse.text), 'text/html').body
  const fields = infoboxFields(root)
  root.querySelectorAll(WIKI_JUNK).forEach((x) => x.remove())
  // Drop the list-of-sources sections at the end (the heading may be wrapped in a <div class="mw-heading">).
  for (const h of [...root.querySelectorAll('h2')]) {
    if (!WIKI_TAIL.test(h.textContent?.replace(/\[.*?\]/g, '').trim() ?? '')) continue
    const start = h.parentElement?.classList.contains('mw-heading') ? h.parentElement : h
    let next = start.nextElementSibling
    while (next && next.tagName !== 'H2' && !next.querySelector('h2')) {
      const after = next.nextElementSibling
      next.remove()
      next = after
    }
    start.remove()
  }
  let body = unseen(htmlToMarkdown(root.innerHTML))
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  if (body.length > MAX_BODY) body = `${body.slice(0, MAX_BODY).replace(/\s+\S*$/, '')}…\n\n*(The article goes on; open it on the wiki for the rest.)*`
  const url = info.articles ? info.articles.replace('$1', encodeURIComponent(title.replace(/ /g, '_')).replace(/%2F/g, '/')) : hit.source.article!(title)
  const licence = info.licence ?? hit.source.licence
  return {
    title,
    summary: firstLine(body),
    body,
    fields,
    type: wikiType(fields),
    credit: `*From “[${title}](${url})” on the ${hit.source.name}${licence ? `, under [${licence.name}](${licence.url})` : ''}. Keep this line if you share the page.*`,
    url,
  }
}

// ---------- rules that come with the app ----------

/** One entry of a rules file in public/rules/ (see scripts/build-daggerheart.mjs). */
export interface BundledEntry {
  /** Title, kind ("Adversary"), page type, Markdown, details. */
  t: string
  k: string
  y: EntityType
  b: string
  f: Found['fields']
  /** The book it is from, when the rules file holds several (Pathfinder Monster Core). */
  s?: string
  /** A page elsewhere to read more on (a beast's page at The Medieval Bestiary). */
  u?: string
  /** Other names it is found by ("cockatrice" for the basilisk). */
  a?: string[]
}
interface BundledRules {
  name: string
  credit: string
  /** Entries with a page elsewhere (`u`): the sentence that points there, with {name} and {url}. The credit is then the file's own words, not "… from the …". */
  more?: string
  entries: BundledEntry[]
}
const bundled = new Map<string, Promise<BundledRules>>()

export function rulesFor(source: LookupSource) {
  const known = bundled.get(source.id)
  if (known) return known
  const p = (getJson(`${import.meta.env.BASE_URL}${source.data}`) as Promise<BundledRules>).then((r) => {
    if (!Array.isArray(r?.entries)) throw new LookupError('missing')
    return r
  })
  bundled.set(source.id, p)
  p.catch(() => bundled.delete(source.id))
  return p
}

/** A rules file already asked for on this device (Look it up opened it), without asking for it: search answers from it only then. */
export const rulesIfLoaded = (source: LookupSource) => bundled.get(source.id)

/** Words as they're compared: lower case, without accents or punctuation. */
const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9+]+/g, ' ')
    .trim()

const headingCache = new WeakMap<BundledEntry, string>()
const headings = (e: BundledEntry) => {
  let h = headingCache.get(e)
  if (h === undefined) {
    h = fold(
      e.b
        .split('\n')
        .filter((l) => l.startsWith('#'))
        .join(' '),
    )
    headingCache.set(e, h)
  }
  return h
}

/** Names first (exact, then starting with the words, then containing them all), then a heading inside, then text that has every word. */
async function searchBundled(source: LookupSource, words: string, only?: RegExp): Promise<Hit[]> {
  const rules = await rulesFor(source)
  const q = fold(words)
  const terms = q.split(' ').filter(Boolean)
  if (!terms.length) return []
  const scored: [number, BundledEntry][] = []
  for (const e of rules.entries) {
    if (only && !only.test(e.k)) continue
    const title = fold(e.t)
    const also = (e.a ?? []).map(fold)
    let score = 0
    if (title === q) score = 100
    else if (also.includes(q)) score = 90
    else if (title.startsWith(q)) score = 80
    else if (also.some((a) => a.startsWith(q))) score = 70
    else if (terms.every((t) => title.includes(t))) score = 60
    // A rule that has the words as one of its own headings ("Vulnerable" under Conditions) comes next.
    else if (terms.every((t) => headings(e).includes(t))) score = 50
    else if (terms.every((t) => fold(`${e.k} ${e.b}`).includes(t))) score = 20 - Math.min(10, e.b.length / 2000)
    if (score) scored.push([score, e])
  }
  return scored
    .sort((a, b) => b[0] - a[0] || a[1].t.localeCompare(b[1].t))
    .slice(0, 40)
    .map(([, e]) => ({
      source,
      title: e.t,
      kind: e.k,
      snippet: bundledLine(e),
      bundled: e,
      type: e.y,
    }))
}

async function readBundled(hit: Hit): Promise<Found> {
  const rules = await rulesFor(hit.source)
  const e = hit.bundled!
  return {
    title: e.t,
    summary: bundledLine(e),
    body: e.b,
    fields: e.f,
    type: e.y,
    credit:
      e.u && rules.more
        ? `*${rules.credit} ${rules.more.replace('{name}', () => e.t).replace('{url}', () => e.u!)}*`
        : `*${e.k} from ${e.s ? `${e.s} (the ${rules.name})` : `the ${rules.name}`}. ${rules.credit}*`,
    url: e.u ?? hit.source.site,
  }
}

/** Everything a rules file holds of each kind, for a file small enough to browse (Beast lore): the kinds in the file's own order, each with its entries by name. */
export async function browseBundled(source: LookupSource): Promise<{ kind: string; hits: Hit[] }[]> {
  const rules = await rulesFor(source)
  const kinds: { kind: string; hits: Hit[] }[] = []
  for (const e of rules.entries) {
    let k = kinds.find((x) => x.kind === e.k)
    if (!k) kinds.push((k = { kind: e.k, hits: [] }))
    k.hits.push({ source, title: e.t, kind: e.k, snippet: bundledLine(e), bundled: e, type: e.y })
  }
  return kinds
}

// ---------- either ----------

/**
 * Searches one source (`onSome` hears results early from a source that answers in parts). Throws
 * LookupError('offline') when it can't be reached. `only` keeps the kinds of thing it matches
 * ("Monster", "Creature", "Adversary" for the fight list's Add from the rules); a wiki has no kinds,
 * so it finds nothing then.
 */
export function search(source: LookupSource, words: string, onSome?: (hits: Hit[]) => void, only?: RegExp): Promise<Hit[]> {
  if (source.kind === 'open5e') return searchOpen5e(source, words, onSome, only)
  if (source.kind === 'wiki') return only ? Promise.resolve([]) : searchWiki(source, words)
  if (source.kind === 'bundled') return searchBundled(source, words, only)
  if (source.kind === 'peek') return only ? Promise.resolve([]) : searchFashion(source, words)
  return Promise.resolve([])
}

/** The Fashion History Timeline's own search (src/lookup/fashionSearch.ts): results that only link there. */
async function searchFashion(source: LookupSource, words: string): Promise<Hit[]> {
  return readFashion(await getJson(fashionAddress(words))).map((h) => ({ source, title: h.title, kind: h.kind, snippet: h.line, type: 'lore', url: h.url, thumb: h.thumb }))
}

/** Everything about one result, ready to show and save. Wikis give their opening part unless `whole`. */
export async function read(hit: Hit, whole = false): Promise<Found> {
  if (hit.source.kind === 'open5e') return readOpen5e(hit)
  if (hit.source.kind === 'bundled') return readBundled(hit)
  return readWiki(hit, whole)
}

/** The text a page gets: what was found, then the credit line. */
export const pageBody = (f: Found) => `${f.body}\n\n---\n\n${f.credit}`
