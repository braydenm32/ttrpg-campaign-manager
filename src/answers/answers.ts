import { ENTITY_TYPES, lowerKind, typeLabel, type Entity, type EntityType, type Pin, type World, type WorldMap } from '../db'
import { roll, type Roll } from '../dice'
import { POOL_WORDS } from '../actionRoll'
import { addDays, cleanCalendar, formatDate, holidaysOn, moonPhase, toDays } from '../calendar'
import { tidyPurse } from '../purse'
import { partyLoot } from '../counts'
import { distanceText, OVERLAND, pathPixels, scaleOf, toDistance, travelDays } from '../travel'
import { folded, rankOf, RANK, readQuery, type Folded } from '../finder'
import { rollOnTable } from '../tables'
import { typePath, worldPath } from '../paths'
import { firstName } from '../firstName'

/**
 * The sums of “Search that answers and does” (the owner's 23b, 7c): what the typed words answer,
 * and what they can do after a “>”. Pure: everything comes in as `AnswerFacts`, and the answers go
 * out as plain rows that say what Enter does (`does`), which `runAnswer` (src/answers/run.ts) carries
 * out. Nothing here reads the database or draws anything, so another screen (the Lectern's bar) gives
 * the same answers, and tests/answers.spec.ts checks them without a browser.
 */

export type AnswerIcon = 'dice' | 'date' | 'clock' | 'coins' | 'ruler' | 'table' | 'beast' | 'rule' | 'gift' | 'show' | 'hint'

/** What Enter does with an answer (see runAnswer). */
export type AnswerDo =
  /** Rolls again (dice or a table), keeping the box open. A dice roll is noted in the session being played. */
  | { kind: 'again'; key: string; reroll: () => Roll | string }
  /** Opens a screen of the app. */
  | { kind: 'go'; to: string }
  /** Opens Look it up with these words in its box (`from`: a source to start on). */
  | { kind: 'lookup'; words: string; refs?: boolean; from?: string }
  /** Puts these words in the box instead (an example, or “>” in front). */
  | { kind: 'type'; text: string }
  /** Moves the world's date by so many days (asks first when pages the GM set to reveal that day come out). */
  | { kind: 'date'; days: number; reveals: string[] }
  /** Moves the in-game clock by so many hours. */
  | { kind: 'hours'; hours: number }
  /** Hands an item page that exists to a character (an id) or the party. */
  | { kind: 'hand'; itemId: string; to: string }
  /** Makes a new item page carried by a character (an id) or the party (LootGive's sum, src/giveItem.ts). */
  | { kind: 'make'; name: string; to: string }
  /** Puts a page on players' screens (Show this page: a page they can't read yet gets the reveal's review). */
  | { kind: 'show'; pageId: string }

export interface Answer {
  key: string
  icon: AnswerIcon
  /** The small line on top: what kind of answer it is (“Roll · 2d6+3”, “Do · Party loot”). */
  label: string
  /** The answer itself, or what it does, in large. */
  title: string
  /** A line under it, then a quieter one. */
  sub?: string
  more?: string
  /** What Enter (a tap on a phone) does, in a few words: “roll again”, “move the date”. */
  enter: string
  does: AnswerDo
  /** It changes the world (only ever after a “>”). */
  changes: boolean
  /** It reaches players: straight away (with Undo), or only after asking first. */
  reaches?: 'yes' | 'asks'
  /** It leaves an Undo. */
  undo: boolean
  /** An example of what can be typed (the list after a lone “>”): drawn as the words to type. */
  example?: boolean
  /** Its place in the list (pages named exactly are 100). */
  score: number
}

/** One bundled rules entry, as Look it up's files keep them (src/lookup/fetch.ts BundledEntry). */
export interface RulesEntry {
  t: string
  k: string
  b: string
  a?: string[]
  f?: { key: string; value: string }[]
}

/** The world folded once per change, not on every key (see prepareAnswers). */
export interface Prepared {
  /** Pages with their names (and nicknames) folded; templates left out. */
  pages: { e: Entity; names: Folded[] }[]
  tables: { e: Entity; names: Folded[] }[]
  /** Where each page stands on a map that has a scale: its pins' spots (tokens and the party marker left out). */
  spots: Map<string, { map: WorldMap; at: [number, number] }[]>
}

/** Everything the answers read. Make `prepared` with prepareAnswers once per change of the world. */
export interface AnswerFacts {
  world: World
  /** The owner or a co-GM, in the GM's view: everything. Anyone else gets a plain dice roll and nothing more. */
  gm: boolean
  /** A world with no game in it (no campaign, or Hide game tools): no purse, give, show, clock or rules. */
  building: boolean
  prepared: Prepared
  /** The world's party for “give” (partyOf with the campaign in hand). */
  party: Entity[]
  /** Beast lore's entries, once loaded. */
  beasts?: RulesEntry[]
  /** The game's own rules that come with the app, once loaded (Daggerheart; Pathfinder and Starfinder 2e once Look it up opened them). */
  rules?: { name: string; source: string; entries: RulesEntry[] }
  /** The game's conditions (the fighters' list) and its name, for a game whose rules aren't in the app. */
  conditions?: string[]
  game?: string
}

/** A roll stays as it is while the box does: `once` keeps what was made under a key until Enter rolls again. */
export interface Rolls {
  once: <T>(key: string, make: () => T) => T
}

/** Folds the world's names once (call it again only when pages, maps or pins change). */
/** The pages' names folded once per list of pages (a WeakMap on the array, so a list must not be changed in place): a change of maps or pins folds nothing again. */
const foldedPages = new WeakMap<Entity[], Pick<Prepared, 'pages' | 'tables'>>()

export function prepareAnswers({ entities, maps, pins }: { entities: Entity[]; maps: WorldMap[]; pins: Pin[] }): Prepared {
  let folds = foldedPages.get(entities)
  if (!folds) {
    const pages = entities.filter((e) => !e.template).map((e) => ({ e, names: [e.name, ...(e.aliases ?? [])].map((n) => folded(n)) }))
    folds = { pages, tables: pages.filter((p) => p.e.type === 'table') }
    foldedPages.set(entities, folds)
  }
  const { pages, tables } = folds
  const scaled = new Map(maps.filter((m) => scaleOf(m)).map((m) => [m.id, m]))
  const spots = new Map<string, { map: WorldMap; at: [number, number] }[]>()
  for (const p of pins) {
    if (!p.entityId || p.token || p.party || p.kind === 'line') continue
    const map = scaled.get(p.mapId)
    const at = spotOf(p)
    if (!map || !at) continue
    const list = spots.get(p.entityId) ?? []
    list.push({ map, at })
    spots.set(p.entityId, list)
  }
  return { pages, tables, spots }
}

/** A pin's spot, or the middle of a region's outline (a town drawn on the map is a region). */
function spotOf(p: Pin): [number, number] | undefined {
  if (p.position) return p.position
  if (!p.points?.length) return undefined
  return [p.points.reduce((n, x) => n + x[0], 0) / p.points.length, p.points.reduce((n, x) => n + x[1], 0) / p.points.length]
}

/** The pages a name answers to, best first: a name that is it or starts with it, and with `near` one with the letters inside it. */
function named<T extends { e: Entity; names: Folded[] }>(words: string, list: T[], near = false): Entity[] {
  const q = readQuery(words)
  if (!q.q) return []
  const out: { e: Entity; rank: number }[] = []
  for (const p of list) {
    const r = rankOf(q, p.names)
    const rank = r >= RANK.names ? r : near && p.names.some((n) => n.text.includes(q.q)) ? 1 : 0
    if (rank) out.push({ e: p.e, rank })
  }
  return out.sort((a, b) => b.rank - a.rank || a.e.name.localeCompare(b.e.name)).map((x) => x.e)
}

const DICE = /^(?:roll\s+)?((?:\d*d(?:\d+|%|f)[^\s+-]*|duality)(?:\s*[+-]\s*(?:\d*d(?:\d+|%|f)[^\s+-]*|\d+))*)\s*$/i
/** Blades in the Dark's rolls (“risky 2 great”, “resist 3”), always with their number: “resist” alone is a word to find. */
const POOL_DICE = new RegExp(`^(?:roll\\s+)?(${POOL_WORDS})$`, 'i')
const DATE_WORDS = /^(today|date|the date|what day( is it)?|day|moons?|the moons?|what('?s| is) the date)\??$/
const PURSE_WORDS = /^(purse|the purse|party purse|the party'?s purse|coins?|money|gold|how much (money|coin|gold)( do (we|they) have)?)\??$/
const STEP = /^([+-])\s*(\d{1,4})\s*(d|days?|w|weeks?|h|hrs?|hours?)?$/i
/** The same steps in everyday words (“next day”, “tomorrow”, “the next week”): read as “+1 day”, “+1 week” (FRAME-34). */
const STEP_WORDS: [RegExp, string][] = [
  [/^(the )?(next day|day after|tomorrow|a day later|one day later)$/i, '+1 day'],
  [/^(the )?(next week|week after|a week later|one week later)$/i, '+1 week'],
  [/^(the )?(previous day|day before|yesterday)$/i, '-1 day'],
]
const stepIn = (q: string) => STEP.exec(STEP_WORDS.find(([words]) => words.test(q))?.[1] ?? q)
const ASKS_WHAT = /^(what can (search|it|this) do|search help|commands?|actions?|what can i type)\??$/
const PHASE_WORD = (p: string) => p.replace(/^[^A-Za-z]+/, '')
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
/** Markdown read as plain words, for a line under an answer. */
const plainLine = (md: string) =>
  md
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#*_`>|~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
const cut = (s: string, n = 220) => (s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, '')}…` : s)

/**
 * The answers for what is typed, best first. Without “>”: answers only (a roll, the date, the purse,
 * how far, a table, a beast, a rule), and a line that offers “>” for words that name an act. With “>”:
 * the acts, and any answer the words still give; a lone “>” lists an example of each.
 */
export function answersFor(text: string, f: AnswerFacts, rolls: Rolls): Answer[] {
  const raw = text.trim()
  const acting = raw.startsWith('>')
  const q = acting ? raw.slice(1).trim() : raw
  // Anyone but the GM: a plain dice roll, and only without “>” (their search is otherwise as it was).
  if (!f.gm) return acting ? [] : diceAnswer(q, rolls, false)
  if (acting && !q) return examples(f)
  if (!q) return []
  const out = [...answers(q, f, rolls)]
  if (acting) out.push(...acts(q, f))
  else {
    const hint = actHint(q, f)
    if (hint) out.push(hint)
  }
  return out.sort((a, b) => b.score - a.score)
}

/** A dice roll (“2d6+3”, “roll d20”, “duality”). */
function diceAnswer(q: string, rolls: Rolls, gm: boolean): Answer[] {
  const pool = POOL_DICE.exec(q)
  const m = pool ?? DICE.exec(q)
  if (!m) return []
  const expr = pool ? m[1].trim().replace(/\s+/g, ' ') : m[1].replace(/\s+/g, '')
  const key = `roll:${expr.toLowerCase()}`
  let r: Roll
  try {
    r = rolls.once(key, () => roll(expr))
  } catch {
    return []
  }
  return [
    {
      key: 'answer:roll',
      icon: 'dice',
      label: `Roll · ${r.expr}`,
      title: `${r.total}${r.outcome ? ` ${r.outcome}` : ''}`,
      sub: r.detail,
      enter: 'roll again',
      does: { kind: 'again', key, reroll: () => roll(expr) },
      changes: false,
      undo: gm,
      score: 250,
    },
  ]
}

function answers(q: string, f: AnswerFacts, rolls: Rolls): Answer[] {
  const { world, prepared } = f
  const w = worldPath(world.id)
  const low = readQuery(q).q
  const out: Answer[] = [...diceAnswer(q, rolls, true)]
  // Today's date and the moons.
  const cal = cleanCalendar(world.calendar)
  if (DATE_WORDS.test(low)) {
    if (cal?.today) {
      const days = toDays(cal, cal.today)
      const moons = cal.moons.map((m) => `${m.name}: ${PHASE_WORD(moonPhase(m, days, cal))}`)
      const feast = holidaysOn(cal, cal.today)
      const next = [1, 2, 3, 4, 5, 6, 7].flatMap((k) => holidaysOn(cal, addDays(cal, cal.today!, k)).map((h) => `${h} ${k === 1 ? 'tomorrow' : `in ${k} days`}`))[0]
      out.push({
        key: 'answer:date',
        icon: 'date',
        label: 'Today in the world',
        title: formatDate(cal, cal.today),
        sub: moons.join(' · ') || undefined,
        more: [feast.length ? `Today: ${feast.join(', ')}` : '', next ? `Next: ${next}` : ''].filter(Boolean).join(' · ') || undefined,
        enter: 'open Date and time',
        does: { kind: 'go', to: `${w}/date` },
        changes: false,
        undo: false,
        score: 240,
      })
    } else
      out.push({
        key: 'answer:date',
        icon: 'date',
        label: 'Today in the world',
        title: 'No date yet',
        sub: 'This world has no calendar date set.',
        enter: 'set one in Date and time',
        does: { kind: 'go', to: `${w}/date` },
        changes: false,
        undo: false,
        score: 240,
      })
  }
  // The party's purse (a game tool).
  if (!f.building && PURSE_WORDS.test(low)) {
    const entities = prepared.pages.map((p) => p.e)
    const loot = partyLoot(entities, world)
    const have = tidyPurse(world.partyCoin).filter((c) => c.amount)
    const carried = loot.members.reduce((n, m) => n + m.items.length, 0)
    out.push({
      key: 'answer:purse',
      icon: 'coins',
      label: 'The party’s purse',
      title: have.length ? have.map((c) => `${c.amount.toLocaleString()} ${c.name}`).join(' · ') : 'Empty',
      sub: `${plural(loot.stash.length, 'item')} in the stash · ${carried} carried by the characters`,
      enter: 'open Party loot',
      does: { kind: 'go', to: `${w}/loot` },
      changes: false,
      undo: false,
      score: 240,
    })
  }
  const count = countAnswer(low, f)
  if (count) out.push(count)
  const far = farAnswer(q, f)
  if (far) out.push(far)
  const table = tableAnswer(q, f, rolls)
  if (table) out.push(table)
  const beast = beastAnswer(q, f)
  if (beast) out.push(beast)
  const rule = ruleAnswer(q, f)
  if (rule) out.push(rule)
  if (ASKS_WHAT.test(low))
    out.push({
      key: 'answer:what',
      icon: 'hint',
      label: 'Search',
      title: 'Type > to see what search can do',
      sub: 'It answers as you type (a roll, today, how far, a table), and does things after a “>”.',
      enter: 'show me',
      does: { kind: 'type', text: '>' },
      changes: false,
      undo: false,
      score: 96,
    })
  return out
}

const HOW_MANY = /^how many (.+?)(?: (?:are there|do (?:we|i) have|have (?:we|i) got))?\s*\??$/
/** Other everyday words for a kind of page, for “how many people”. */
const COUNT_WORDS: Partial<Record<EntityType, string[]>> = { npc: ['people', 'person', 'npc'], location: ['location'], pc: ['pc', 'character'] }
/** “how many npcs”, “how many places are there”: the pages of a kind (a kind of the world's own too), or every page. */
function countAnswer(low: string, f: AnswerFacts): Answer | undefined {
  const asked = HOW_MANY.exec(low)?.[1].trim()
  if (!asked) return undefined
  const { world } = f
  const pages = f.prepared.pages.map((p) => p.e)
  const is = (word: string) => [word, `${word}s`].includes(asked)
  const kinds = [...ENTITY_TYPES.filter((t) => t !== 'custom').map((type) => ({ type, customType: undefined as string | undefined })), ...(world.customTypes ?? []).map((c) => ({ type: 'custom' as EntityType, customType: c.id }))]
  const kind = kinds.find((k) => {
    const l = typeLabel(k, world)
    return [l.one, l.many].some((x) => readQuery(x).q === asked) || (!k.customType && (COUNT_WORDS[k.type] ?? []).some(is))
  })
  if (!kind && !is('page')) return undefined
  const those = kind ? pages.filter((e) => e.type === kind.type && (!kind.customType || e.customType === kind.customType)) : pages
  const l = kind ? typeLabel(kind, world) : { one: 'page', many: 'pages' }
  const secret = those.filter((e) => e.visibility === 'gm').length
  return {
    key: 'answer:count',
    icon: 'table',
    label: 'Count',
    title: `${those.length.toLocaleString()} ${lowerKind(those.length === 1 ? l.one : l.many)}`,
    sub: those.length ? `${secret.toLocaleString()} ${f.building ? 'Private' : 'GM only'} · ${(those.length - secret).toLocaleString()} ${f.building ? 'Public' : 'players can see'}` : undefined,
    enter: 'open the list',
    does: { kind: 'go', to: kind ? typePath(world.id, kind.type, kind.customType) : `${worldPath(world.id)}/everything` },
    changes: false,
    undo: false,
    score: 240,
  }
}

/** Days on the road in words. */
const daysWords = (n: number | undefined) => (n === undefined ? '' : n < 0.4 ? 'under half a day' : n < 0.75 ? 'half a day' : n < 1.25 ? 'a day' : `about ${Math.round(n * 2) / 2} days`)

/** “Cinderford to Fort Mercy”, “how far from A to B”: measured straight on a map both stand on, by its scale. */
function farAnswer(q: string, f: AnswerFacts): Answer | undefined {
  const m = /^(?:how far(?: is it)?\s+)?(?:from\s+)?(.+?)\s+(?:to|and)\s+(.+?)\??$/i.exec(q)
  if (!m || /^(give|show)\s/i.test(q)) return undefined
  const { pages, spots } = f.prepared
  // Words that are a page's own name (“Road to Ruin”) are that page, not a trip.
  const whole = readQuery(q)
  if (pages.some((p) => rankOf(whole, p.names) >= RANK.starts)) return undefined
  const a = named(m[1], pages)[0]
  const b = named(m[2], pages)[0]
  if (!a || !b || a.id === b.id) return undefined
  const w = worldPath(f.world.id)
  const label = `How far · ${a.name} to ${b.name}`
  // Every map both stand on; an overland one (miles, leagues) before a battle map.
  const both = (spots.get(a.id) ?? []).flatMap((x) => (spots.get(b.id) ?? []).filter((y) => y.map.id === x.map.id).map((y) => ({ map: x.map, from: x.at, to: y.at })))
  const best = both.sort((x, y) => Number(OVERLAND.includes(scaleOf(y.map)!.unit)) - Number(OVERLAND.includes(scaleOf(x.map)!.unit)))[0]
  if (!best) {
    const missing = [a, b].filter((x) => !spots.has(x.id))
    return {
      key: 'answer:far',
      icon: 'ruler',
      label,
      title: 'Not on one map with a scale',
      sub: missing.length ? `${missing.map((x) => x.name).join(' and ')} ${missing.length === 1 ? 'has' : 'have'} no pin on a map with a scale yet.` : 'They are on different maps.',
      more: 'Put both on one map, and give it a scale, and search can measure it.',
      enter: 'open Maps',
      does: { kind: 'go', to: `${w}/maps` },
      changes: false,
      undo: false,
      score: 235,
    }
  }
  const scale = scaleOf(best.map)!
  const dist = toDistance(pathPixels([best.from, best.to]), scale)
  const foot = travelDays(dist, scale.unit, 'foot')
  const horse = travelDays(dist, scale.unit, 'horse')
  return {
    key: 'answer:far',
    icon: 'ruler',
    label,
    title: `${distanceText(dist, scale.unit)} as the crow flies`,
    sub: foot !== undefined ? `On foot ${daysWords(foot)} · riding ${daysWords(horse)}` : undefined,
    more: `Measured on the map ${best.map.name}, by its scale. Roads wind: a trip on the map counts the way you take.`,
    enter: 'open the map',
    does: { kind: 'go', to: `${w}/maps/${best.map.id}` },
    changes: false,
    undo: false,
    score: 235,
  }
}

/** “soldier name”, “roll on weather”: a line from one of the world's own tables. */
function tableAnswer(q: string, f: AnswerFacts, rolls: Rolls): Answer | undefined {
  const { tables } = f.prepared
  if (!tables.length) return undefined
  const asked = /^roll\s/i.test(q)
  const tq = q.replace(/^roll\s+(on\s+)?/i, '').replace(/^(a|an|the)\s+/i, '')
  if (tq.length < 3) return undefined
  const qq = readQuery(tq)
  // “names” alone is any table of names; otherwise the table's name, its plural forgiven (“soldier name”).
  const t = /^names?$/i.test(tq)
    ? tables.find((x) => /names/i.test(x.e.name))?.e
    : tables.find((x) => rankOf(qq, [...x.names, ...x.names.map((n) => folded(n.text.replace(/s\b/g, '')))]) >= (asked ? RANK.names : RANK.starts))?.e
  if (!t) return undefined
  const all = tables.map((x) => x.e)
  const key = `table:${t.id}`
  const line = rolls.once(key, () => rollOnTable(t, all))
  return {
    key: 'answer:table',
    icon: 'table',
    label: `From your table · ${t.name}`,
    title: line || '(an empty line)',
    more: t.visibility === 'gm' ? 'A GM-only table: nothing is shown to players.' : undefined,
    enter: 'roll again',
    does: { kind: 'again', key, reroll: () => rollOnTable(t, all) },
    changes: false,
    undo: false,
    score: 230,
  }
}

/** Beast lore's names, folded once per list (a WeakMap on the entries). */
const beastNames = new WeakMap<RulesEntry[], Folded[][]>()
function beastAnswer(q: string, f: AnswerFacts): Answer | undefined {
  const list = f.beasts
  const words = q.replace(/^(beast|lore|beast lore)\s+/i, '')
  if (!list || words.length < 3) return undefined
  let names = beastNames.get(list)
  if (!names) beastNames.set(list, (names = list.map((e) => [e.t, ...(e.a ?? [])].map((n) => folded(n)))))
  const qq = readQuery(words)
  const i = names.findIndex((n) => rankOf(qq, n) >= RANK.starts)
  if (i < 0) return undefined
  const beast = list[i]
  const opening = plainLine(beast.b.split('\n').find((l) => l.trim() && !l.startsWith('#')) ?? '')
  const fields = (beast.f ?? []).filter((x) => /found in|weakness/i.test(x.key))
  return {
    key: 'answer:beast',
    icon: 'beast',
    label: 'Beast lore · comes with the app',
    title: beast.t,
    sub: cut(opening),
    more: fields.map((x) => `${x.key}: ${x.value}`).join(' · ') || undefined,
    enter: 'read it in Look it up',
    does: { kind: 'lookup', words: beast.t, refs: true, from: 'beasts' },
    changes: false,
    undo: false,
    score: 96,
  }
}

/** A rules file's rules and conditions by name, and the sections under their headings, folded once per file. */
interface RuleSpot {
  name: string
  folded: Folded[]
  text: string
}
const ruleSpots = new WeakMap<RulesEntry[], RuleSpot[]>()
function spotsOf(entries: RulesEntry[]) {
  let spots = ruleSpots.get(entries)
  if (spots) return spots
  spots = []
  for (const e of entries) {
    if (!/^(rules|condition|action)/i.test(e.k)) continue
    spots.push({ name: e.t, folded: [e.t, ...(e.a ?? [])].map((n) => folded(n)), text: e.b })
    // A heading inside a rule (“Vulnerable” under Conditions) with the words under it.
    const lines = e.b.split('\n')
    lines.forEach((l, i) => {
      const h = /^(#{2,6})\s+(.+)$/.exec(l)
      if (!h) return
      const depth = h[1].length
      const end = lines.findIndex((x, j) => j > i && /^(#{2,6})\s/.test(x) && x.indexOf(' ') <= depth)
      const name = h[2].trim().toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase())
      spots!.push({ name, folded: [folded(name)], text: lines.slice(i + 1, end < 0 ? undefined : end).join('\n') })
    })
  }
  ruleSpots.set(entries, spots)
  return spots
}

/** A rule or condition: from the game's own rules when they come with the app, else its name with a way to Look it up. */
function ruleAnswer(q: string, f: AnswerFacts): Answer | undefined {
  if (f.building) return undefined
  const words = q.replace(/^(rule|rules|condition)\s+/i, '')
  if (words.length < 3) return undefined
  const qq = readQuery(words)
  if (f.rules) {
    const spot = spotsOf(f.rules.entries).find((s) => rankOf(qq, s.folded) >= RANK.exact) ?? spotsOf(f.rules.entries).find((s) => rankOf(qq, s.folded) >= RANK.starts)
    if (!spot) return undefined
    const lines = spot.text.split('\n').map(plainLine).filter(Boolean)
    return {
      key: 'answer:rule',
      icon: 'rule',
      label: `Rules · ${f.rules.name}`,
      title: spot.name,
      sub: cut(lines[0] ?? ''),
      more: lines[1] ? cut(lines[1], 160) : undefined,
      enter: 'read it in Look it up',
      does: { kind: 'lookup', words: spot.name, from: f.rules.source },
      changes: false,
      undo: false,
      score: 97,
    }
  }
  const c = (f.conditions ?? []).find((x) => rankOf(qq, [folded(x)]) >= RANK.starts)
  if (!c) return undefined
  return {
    key: 'answer:rule',
    icon: 'rule',
    label: `Rules · a condition${f.game ? ` in ${f.game}` : ''}`,
    title: c,
    sub: 'Its rules aren’t in the app for this game: Look it up reads them from the game’s open rules.',
    enter: 'look it up',
    does: { kind: 'lookup', words: c },
    changes: false,
    undo: false,
    score: 97,
  }
}

/** Words that name an act, typed without “>”: one line that offers to put the “>” in front. */
function actHint(q: string, f: AnswerFacts): Answer | undefined {
  const game = !f.building
  const what = stepIn(q) ? 'move the date' : game && /^give\s+\S+\s+\S/i.test(q) ? 'give it' : game && /^show\s+\S/i.test(q) ? 'show it to players' : ''
  if (!what) return undefined
  return {
    key: 'answer:act-hint',
    icon: 'hint',
    label: 'Search can do this',
    title: `Type > first to ${what}`,
    sub: 'Things that change the world or reach players start with a “>”, so a search never does them by surprise.',
    enter: 'put the > in',
    does: { kind: 'type', text: `>${q}` },
    changes: false,
    undo: false,
    score: 64,
  }
}

/** Every act the words name, after a “>”. */
function acts(q: string, f: AnswerFacts): Answer[] {
  const { world } = f
  const out: Answer[] = []
  const w = worldPath(world.id)
  const step = stepIn(q)
  const cal = cleanCalendar(world.calendar)
  if (step) {
    const n = Number(step[2]) * (step[1] === '-' ? -1 : 1)
    const unit = (step[3] ?? 'day').toLowerCase()
    if (unit.startsWith('h')) {
      // The in-game clock is a game tool.
      if (!f.building && n)
        out.push({
          key: 'act:hours',
          icon: 'clock',
          label: 'Do · the clock',
          title: `Move the clock ${n > 0 ? 'on' : 'back'} ${plural(Math.abs(n), 'hour')}`,
          more: 'Past midnight the date moves too. Players see the time only while it is shown.',
          enter: 'move it',
          does: { kind: 'hours', hours: n },
          changes: true,
          undo: true,
          score: 250,
        })
    } else if (!cal?.today)
      out.push({
        key: 'act:date',
        icon: 'date',
        label: 'Do · the date',
        title: 'This world has no date yet',
        sub: 'Set today’s date in Date and time, and search can move it.',
        enter: 'open Date and time',
        does: { kind: 'go', to: `${w}/date` },
        changes: false,
        undo: false,
        score: 250,
      })
    else if (n) {
      const week = unit.startsWith('w')
      const days = week ? n * (cal.weekdays.length || 7) : n
      const to = addDays(cal, cal.today, days)
      const word = Math.abs(n) === 1 ? (week ? 'a week' : 'a day') : `${Math.abs(n)} ${week ? 'weeks' : 'days'}`
      const moons = cal.moons.map((m) => `${m.name}: ${PHASE_WORD(moonPhase(m, toDays(cal, to), cal))}`).join(' · ')
      const feasts = holidaysOn(cal, to)
      // Pages the GM set to be revealed on a day this step reaches come out with it: those ask first.
      const end = toDays(cal, to)
      const reveals = days > 0 ? Object.entries(world.gmScreen?.revealOn ?? {}).flatMap(([id, d]) => (toDays(cal, d) <= end ? [id] : [])) : []
      const known = reveals.filter((id) => f.prepared.pages.some((p) => p.e.id === id && p.e.visibility === 'gm'))
      out.push({
        key: 'act:date',
        icon: 'date',
        label: 'Do · the date',
        title: `Move the date ${n > 0 ? 'on' : 'back'} ${word}`,
        sub: `${formatDate(cal, cal.today)} → ${formatDate(cal, to)}`,
        more:
          [known.length ? `${plural(known.length, 'page')} you set for that day ${known.length === 1 ? 'is' : 'are'} revealed to players` : '', feasts.length ? `${feasts.join(', ')} that day` : '', moons].filter(Boolean).join(' · ') ||
          undefined,
        enter: known.length ? 'review it' : 'move the date',
        does: { kind: 'date', days, reveals: known },
        changes: true,
        // Players see the world's date; pages set to be revealed then ask first.
        reaches: f.building ? undefined : known.length ? 'asks' : 'yes',
        undo: true,
        score: 250,
      })
    }
  }
  if (!f.building) {
    out.push(...giveActs(q, f))
    out.push(...showActs(q, f))
  }
  return out
}

/** “give Varra the oil tin”, “give the oil tin to Varra”, “give the party a silver locket”. */
export function readGive(q: string, party: Entity[]): { who: Entity | 'party'; item: string } | undefined {
  const m = /^give\s+(.+)$/i.exec(q.trim())
  if (!m) return undefined
  const rest = m[1].trim()
  const holderOf = (name: string): Entity | 'party' | undefined => {
    if (/^(the\s+)?party$|^us$/i.test(name.trim())) return 'party'
    const qq = readQuery(name)
    return party.find((p) => rankOf(qq, [folded(p.name), ...(p.aliases ?? []).map((a) => folded(a))]) >= RANK.starts)
  }
  // “… to Varra” at the end.
  const to = /^(.+?)\s+to\s+(.+)$/i.exec(rest)
  if (to) {
    const who = holderOf(to[2])
    if (who && to[1].trim()) return { who, item: to[1].trim() }
  }
  // “Varra …”: the longest start that names one of the party.
  const words = rest.split(/\s+/)
  for (let k = Math.min(words.length - 1, 4); k >= 1; k--) {
    const who = holderOf(words.slice(0, k).join(' '))
    const item = words.slice(k).join(' ').trim()
    if (who && item) return { who, item }
  }
  return undefined
}

function giveActs(q: string, f: AnswerFacts): Answer[] {
  const read = readGive(q, f.party)
  if (!read) return []
  const holder = read.who === 'party' ? undefined : read.who
  const to = holder ? holder.id : 'party'
  const toWords = holder ? holder.name : 'the party'
  const bare = read.item.replace(/^(a|an|the|some)\s+/i, '').trim()
  if (!bare) return []
  const name = bare.charAt(0).toUpperCase() + bare.slice(1)
  const items = f.prepared.pages.filter((p) => p.e.type === 'item')
  const byId = new Map(f.prepared.pages.map((p) => [p.e.id, p.e]))
  // A character whose page is GM only: a new item stays secret so it never names them to players.
  const secretHolder = !!holder && holder.visibility !== 'players'
  const existing = bare.length > 2 ? named(bare, items, true).find((e) => e.heldBy !== to) : undefined
  const out: Answer[] = []
  if (existing) {
    const now = existing.heldBy === 'party' ? 'the party stash' : existing.heldBy ? (byId.get(existing.heldBy)?.name ?? 'someone') : ''
    out.push({
      key: 'act:hand',
      icon: 'gift',
      label: 'Do · Party loot',
      title: `Hand ${existing.name} to ${toWords}`,
      sub: `Hands over the item page ${existing.name}${now ? ` (now with ${now})` : ' (nobody carries it yet)'}.`,
      more:
        existing.visibility !== 'players'
          ? 'The item is GM only: players don’t see it until you reveal it.'
          : secretHolder
            ? `Players see it in the party stash: ${holder!.name}’s page is GM only, so it never names them.`
            : 'Players see who carries it in Party loot at once.',
      enter: 'hand it over',
      does: { kind: 'hand', itemId: existing.id, to },
      changes: true,
      reaches: existing.visibility === 'players' ? 'yes' : undefined,
      undo: true,
      score: 251,
    })
  }
  out.push({
    key: 'act:make',
    icon: 'gift',
    label: 'Do · Party loot',
    title: `Give a new item, “${name}”, to ${toWords}`,
    sub: `Makes a new item page called “${name}”, ${holder ? `carried by ${holder.name}` : 'in the party stash'}.`,
    more: secretHolder ? `Kept GM only: ${holder!.name}’s page is GM only, so the item never names them.` : 'Players see it in Party loot at once. A GM-only name in it asks first.',
    enter: 'give it',
    does: { kind: 'make', name, to },
    changes: true,
    reaches: secretHolder ? undefined : 'yes',
    undo: true,
    score: existing ? 249 : 250,
  })
  return out
}

/** “show Whitepost”, “show players the letter”: Show this page, through its own review when players can't read it yet. */
function showActs(q: string, f: AnswerFacts): Answer[] {
  const m = /^show\s+(?:(?:to\s+)?(?:the\s+)?players\s+)?(.+)$/i.exec(q.trim())
  if (!m) return []
  const pages = f.prepared.pages.filter((p) => p.e.type !== 'table')
  return named(m[1], pages, true)
    .slice(0, 3)
    .map((page, i) => {
      const hidden = page.visibility !== 'players'
      return {
        key: `act:show:${page.id}`,
        icon: 'show' as const,
        label: 'Do · Show players',
        title: `Show ${page.name} to players`,
        sub: hidden ? `${page.name} is GM only: it would be revealed to every player first.` : 'Puts the page on the table screen and every player’s phone, and keeps it in their Handouts.',
        more: hidden ? 'Asks first, with what players will get. Then it is up, and kept in their Handouts.' : 'Players can already read it, so it goes up at once.',
        enter: hidden ? 'review it' : 'show it',
        does: { kind: 'show' as const, pageId: page.id },
        changes: true,
        reaches: hidden ? ('asks' as const) : ('yes' as const),
        undo: true,
        score: 250 - i,
      }
    })
}

/** What a lone “>” lists: one example of each thing in the world's own names; a thing the world has nothing for is left out, so every line works (FRAME-15). */
function examples(f: AnswerFacts): Answer[] {
  const { prepared } = f
  const placed = prepared.pages.filter((p) => p.e.type === 'location' && prepared.spots.has(p.e.id))
  // Two places on one map with a scale, for “how far”.
  let far: string | undefined
  for (const a of placed) {
    const maps = new Set(prepared.spots.get(a.e.id)!.map((s) => s.map.id))
    const b = placed.find((x) => x.e.id !== a.e.id && prepared.spots.get(x.e.id)!.some((s) => maps.has(s.map.id)))
    if (b) {
      far = `${a.e.name} to ${b.e.name}`
      break
    }
  }
  const tableName = prepared.tables[0]?.e.name.toLowerCase()
  // (a table called “The …” is asked for with “roll on”, as its name alone starts with a word that is skipped)
  const table = tableName && (/^(a|an|the)\s/.test(tableName) || tableName.length < 3 ? `roll on ${tableName}` : tableName)
  const who = f.party.find((p) => p.visibility === 'players') ?? f.party[0]
  const item = prepared.pages.find((p) => p.e.type === 'item' && !p.e.heldBy)?.e.name
  const shown = prepared.pages.find((p) => p.e.type === 'location' && p.e.visibility === 'players')?.e.name ?? prepared.pages.find((p) => p.e.visibility === 'players' && p.e.type !== 'pc')?.e.name
  const list: [string, string, AnswerIcon][] = [
    ['2d6+3', 'Roll dice', 'dice'],
    ['today', 'The date and the moons', 'date'],
    ...(f.building ? [] : [['purse', 'What the party has', 'coins'] as [string, string, AnswerIcon]]),
    ...(far ? [[far, 'How far between two places', 'ruler'] as [string, string, AnswerIcon]] : []),
    ...(table ? [[table, 'Roll on one of your tables', 'table'] as [string, string, AnswerIcon]] : []),
    ['+1 day', 'Move the date on', 'date'],
    ...(f.building
      ? []
      : ([
          [`give ${who ? firstName(who.name) : 'the party'} ${item ? item.replace(/^the\s+/i, 'the ') : 'a silver locket'}`, 'Give an item to a character', 'gift'],
          ...(shown ? [[`show ${shown}`, 'Show a page to players', 'show']] : []),
        ] as [string, string, AnswerIcon][])),
  ]
  return list.map(([typed, what, icon], i) => ({
    key: `example:${i}`,
    icon,
    label: '',
    title: `>${typed}`,
    sub: what,
    enter: 'try it',
    does: { kind: 'type', text: `>${typed}` },
    changes: false,
    undo: false,
    example: true,
    score: 300 - i,
  }))
}
