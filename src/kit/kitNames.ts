/**
 * The sums behind a starter kit's “Make it yours” card (src/kit/KitCard.tsx), with nothing that touches
 * the database: reading the card's list of names as plain words, swapping whole names in text, and
 * dealing surprise names from the app's own name generators. Small, so the backup and the Desk can
 * load it with the app.
 */
import type { KitCardNames } from '../db'
import { generateName } from '../names'

export type KitSurprise = 'person' | 'place' | 'inn' | 'ship' | 'faction' | 'ruin'
const SURPRISES: KitSurprise[] = ['person', 'place', 'inn', 'ship', 'faction', 'ruin']

/** How long a name, a what or a role may be on the card. */
export const NAME_MOST = 80
const ROLE_MOST = 160
/** At most this many names on one card. */
export const NAMES_MOST = 24

const words = (v: unknown, most: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) : '')

/**
 * A card's names as they may be kept: plain words of a sensible length, an id of a sensible shape, each
 * page once, at most NAMES_MOST. A kit file can come from anyone, so whatever else is there is dropped.
 */
export function readKitNames(raw: unknown): KitCardNames | undefined {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as KitCardNames).names)) return undefined
  const seen = new Set<string>()
  const names = (raw as KitCardNames).names.flatMap((n) => {
    if (!n || typeof n !== 'object') return []
    const id = typeof n.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(n.id) ? n.id : ''
    const what = words(n.what, NAME_MOST)
    if (!id || !what || seen.has(id)) return []
    seen.add(id)
    const surprise = SURPRISES.includes(n.surprise as KitSurprise) ? (n.surprise as KitSurprise) : undefined
    return [{ id, what, role: words(n.role, ROLE_MOST), ...(surprise ? { surprise } : {}) }]
  })
  return names.length ? { names: names.slice(0, NAMES_MOST) } : undefined
}

/** A backup's or a kit file's card under the pages' new ids (src/backup.ts). */
export function kitNamesTo(raw: unknown, id: (old: string) => string): KitCardNames | undefined {
  const kit = readKitNames(raw)
  return kit && { names: kit.names.map((n) => ({ ...n, id: id(n.id) })) }
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Both apostrophes read as one, as people type either. */
const norm = (s: string) => s.replace(/['’]/g, '’')

/**
 * Swaps whole names in a piece of text, all at once (so renaming A to B and B to C never makes A a C),
 * inside [[links]] and in plain words alike. A name's letters must match exactly, but a name that starts
 * with “The” is found after “the” too (“stamped with the Moot Hall’s seal”), and keeps the small “the”
 * when the new name also starts with “The”. Never inside a longer word.
 */
export function swapNames(text: string, pairs: [string, string][]) {
  const live = pairs.filter(([from, to]) => from.trim() && from !== to)
  if (!text || !live.length) return text
  const to = new Map(live.map(([f, t]) => [norm(f), t]))
  const alts = [...to.keys()]
    .sort((a, b) => b.length - a.length)
    .map((f) => {
      const body = escape(f).replace(/’/g, "['’]")
      return /^The /.test(f) ? `[Tt]he ${body.slice(4)}` : body
    })
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts.join('|')})(?![\\p{L}\\p{N}])`, 'gu')
  return text.replace(re, (m) => {
    const key = norm(/^the /.test(m) ? `The ${m.slice(4)}` : m)
    const next = to.get(key)
    if (next === undefined) return m
    return /^the /.test(m) && /^The /.test(next) ? `the ${next.slice(4)}` : next
  })
}

/** Every string inside a value swapped, keys left alone (a scene, a fight, a detail). */
export function swapDeep<T>(value: T, pairs: [string, string][]): T {
  if (typeof value === 'string') return swapNames(value, pairs) as T
  if (Array.isArray(value)) return value.map((v) => swapDeep(v, pairs)) as T
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, swapDeep(v, pairs)])) as T
  return value
}

/** Words before a person's name that aren't their first name. */
const TITLES = new Set(
  'the a an old young mother father brother sister aunt uncle grandmother grandfather sir dame lord lady king queen prince princess duke duchess earl count countess baron baroness captain master mistress doctor saint red black white grey gray'.split(' '),
)

/**
 * A person's first name follows their new name when it is safe to: a name of two words or more each
 * side, a first word that is no title (“Mother Wenna”, “Red Annet” keep theirs) and that nothing else
 * in the world is called or written in small letters (so “Brand” of “Brand Mill” or a plain word never
 * moves). `inWorld` is every name and every piece of text in the world.
 */
export function firstNamePair(from: string, to: string, otherNames: string[], text: string): [string, string] | undefined {
  const [f, ...fr] = from.trim().split(/\s+/)
  const [t, ...tr] = to.trim().split(/\s+/)
  if (!fr.length || !tr.length || f === t || f.length < 3 || !/^\p{Lu}/u.test(f) || TITLES.has(f.toLowerCase()) || TITLES.has(t.toLowerCase())) return undefined
  const whole = new RegExp(`(?<![\\p{L}\\p{N}])${escape(f)}(?![\\p{L}\\p{N}])`, 'u')
  if (otherNames.some((n) => whole.test(n))) return undefined
  if (new RegExp(`(?<![\\p{L}\\p{N}])${escape(f.toLowerCase())}(?![\\p{L}\\p{N}])`, 'u').test(text)) return undefined
  return [f, t]
}

const pick = <T,>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)]
const FACTION_A = ['Ferrymen’s', 'Boatwrights’', 'Bargemen’s', 'Watermen’s', 'Lamplighters’', 'Wool', 'Salt', 'Iron', 'Grey', 'Silver', 'Quiet', 'Lantern', 'Black', 'Ashen', 'Wardens’', 'Tinkers’']
const FACTION_B = ['Guild', 'Company', 'Brotherhood', 'Fellowship', 'League', 'Order', 'Circle', 'Hand', 'Crew', 'Gulls', 'Wolves', 'Society']
const RUIN_A = ['Drowned', 'Hollow', 'Broken', 'Sunken', 'Old', 'Silent', 'Black', 'Forgotten', 'Weeping', 'Cold', 'Burnt', 'Shattered', 'Grey', 'Lost']
const RUIN_B = ['Chapel', 'Tower', 'Barrow', 'Vault', 'Cellars', 'Keep', 'Crypt', 'Halls', 'Watch', 'Mine', 'Abbey', 'Undercroft', 'Gate', 'Well']

/** What Surprise me deals for a page of this kind, when the kit didn't say. */
export function surpriseFor(type: string, tags: string[], said?: string): KitSurprise {
  if (said && SURPRISES.includes(said as KitSurprise)) return said as KitSurprise
  if (type === 'npc' || type === 'pc' || type === 'deity') return 'person'
  if (type === 'faction') return 'faction'
  if (type === 'shop' || tags.some((t) => /^(inn|tavern|alehouse)$/i.test(t))) return 'inn'
  if (tags.some((t) => /^ship$/i.test(t))) return 'ship'
  if (tags.some((t) => /dungeon|ruin|crypt|tower|vault/i.test(t))) return 'ruin'
  return 'place'
}

/** One name of that sort, from the app's own name generators (src/names.ts) and the lists above. */
export function dealName(kind: KitSurprise): string {
  if (kind === 'person') return generateName('person', 'common')
  if (kind === 'inn') return generateName('tavern', 'common')
  if (kind === 'ship') return generateName('ship', 'common')
  if (kind === 'faction') return `The ${pick(FACTION_A)} ${pick(FACTION_B)}`
  if (kind === 'ruin') return `The ${pick(RUIN_A)} ${pick(RUIN_B)}`
  return generateName('place', 'common')
}

/** A surprise name that is none of the names taken (any capitals), or the last one dealt after many tries. */
export function dealFreshName(kind: KitSurprise, taken: Set<string>): string {
  let name = dealName(kind)
  for (let i = 0; i < 40 && taken.has(norm(name).toLowerCase()); i++) name = dealName(kind)
  return name
}

/** A name as the card compares it: spaces tidied, both apostrophes one, any capitals. */
export const nameKey = (s: string) => norm(s.replace(/\s+/g, ' ').trim()).toLowerCase()
