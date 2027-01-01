import { liveQuery } from 'dexie'
import { useSyncExternalStore } from 'react'
import { db, type Entity, type EntityType, type World } from './db'
import { keepWorldLooks } from './worldLooks'

/**
 * Short, readable addresses: /w/eldoria/locations or /w/eldoria/p/rusty-tankard instead of long codes.
 * Every link is still made from ids; these helpers turn the ids into names on the way out, and the
 * names back into ids on the way in. The long codes keep working, so old links and bookmarks open
 * the same place (and are tidied to the short form once there).
 */

/**
 * The desktop app keeps the "#/" style: it can't answer a deep address like /w/eldoria by itself.
 * On wardedatlas.com (and the dev server) the "#" is gone.
 */
export const hashRouting = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/** Letters that don't come apart into a plain letter and an accent, written the usual way instead. */
const LATIN: Record<string, string> = { æ: 'ae', ø: 'o', œ: 'oe', ß: 'ss', đ: 'd', ð: 'd', þ: 'th', ł: 'l', ı: 'i', ħ: 'h', ŧ: 't' }

/** "The Rusty Tankard!" → "the-rusty-tankard", "Æthelred" → "aethelred". */
export function slugify(name: string) {
  // (a world or page saved before what comes in was cleaned can have a name that isn't text)
  const s = String(name ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[æøœßđðþłıħŧ]/g, (c) => LATIN[c])
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '')
  return s || 'untitled'
}

/** Section words for each kind of page. */
const TYPE_SLUGS: Record<EntityType, string> = {
  location: 'locations',
  npc: 'npcs',
  pc: 'characters',
  faction: 'factions',
  item: 'items',
  event: 'events',
  quest: 'quests',
  shop: 'shops',
  deity: 'deities',
  lore: 'lore',
  table: 'tables',
  custom: 'other',
}
const SLUG_TYPES = new Map(Object.entries(TYPE_SLUGS).map(([t, s]) => [s, t as EntityType]))
// Loose threads became quests: their old list (and an old address naming the type itself) opens the quests.
SLUG_TYPES.set('loose-threads', 'quest').set('thread', 'quest')
// The tabs' own names typed as an address (PAGES-22 a): /people opens People, tidied to /npcs.
const TAB_WORDS: Record<string, EntityType> = { people: 'npc', places: 'location' }
for (const [word, type] of Object.entries(TAB_WORDS)) SLUG_TYPES.set(word, type)

/** The page type a section word stands for (old addresses used the type itself, so that works too). */
export function sectionType(section: string): EntityType | undefined {
  return SLUG_TYPES.get(section) ?? (section in TYPE_SLUGS ? (section as EntityType) : undefined)
}

// What's known right now. Old names stay in the "back to id" maps so a link made before a rename
// still opens the page.
const worldSlug = new Map<string, string>()
const worldBySlug = new Map<string, string>()
const customSlug = new Map<string, string>() // `${worldId}/${customTypeId}` → slug
const customBySlug = new Map<string, string>() // `${worldId}/${slug}` → custom type id
const pageSlug = new Map<string, string>() // entity id → slug
const pageBySlug = new Map<string, string>() // `${worldId}/${slug}` → entity id
const pageByShort = new Map<string, string>() // `${worldId}/${first letters of the id}` → entity id

let version = 0
const listeners = new Set<() => void>()
function changed() {
  version++
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
/** Re-renders when names change, so a page can tidy its own address. */
export const usePathsVersion = () => useSyncExternalStore(subscribe, () => version)

/** Gives each item a slug of its name, adding -2, -3… for repeats (oldest keeps the plain name). */
function assign<T extends { id: string; createdAt: number }>(items: T[], name: (x: T) => string, put: (x: T, slug: string) => void) {
  const used = new Set<string>()
  for (const x of [...items].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))) {
    const base = slugify(name(x))
    let slug = base
    for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`
    used.add(slug)
    put(x, slug)
  }
}

/** A few letters of a page's id, the same in the GM's world and every player's copy of it. */
const shortId = (id: string) => id.replace(/[^0-9a-z]/gi, '').toLowerCase().slice(0, 6)

/**
 * A page's address name. The oldest page with a name gets the name itself; any other page with the
 * same name (and every page whose name has no Latin letters, "untitled") ends with a few letters of
 * its own id: "gate-guard-3f9a1c". Unlike a count ("-2", "-3"), that never moves to another page when
 * one is deleted or added, and it's the same for the GM and for players, who don't see GM-only pages.
 */
function assignPages(items: Entity[], put: (x: Entity, slug: string) => void) {
  const used = new Set<string>()
  for (const x of [...items].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))) {
    const base = slugify(x.name)
    let slug = base === 'untitled' || used.has(base) ? `${base}-${shortId(x.id)}` : base
    for (let n = 2; used.has(slug); n++) slug = `${base}-${shortId(x.id)}-${n}`
    used.add(slug)
    put(x, slug)
  }
}

// Names things used to have, kept on this device so a bookmark made before a rename still works.
const ALIASES_KEY = 'atlas.worldAliases'
const pageAliasesKey = (worldId: string) => `atlas.pageAliases.${worldId}`
function readAliases(key = ALIASES_KEY): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}')
  } catch {
    return {}
  }
}
function saveAliases(aliases: Record<string, string>, key = ALIASES_KEY) {
  try {
    localStorage.setItem(key, JSON.stringify(aliases))
  } catch {
    // private window: old names are just forgotten on reload
  }
}

function setWorlds(worlds: World[]) {
  // A bookmark made before a world was renamed still finds it, even after a reload.
  const aliases = readAliases()
  worldBySlug.clear()
  for (const [slug, id] of Object.entries(aliases)) worldBySlug.set(slug, id)
  worldSlug.clear()
  assign(worlds, (w) => w.name, (w, slug) => {
    worldSlug.set(w.id, slug)
    worldBySlug.set(slug, w.id)
    aliases[slug] = w.id
    // (only kinds that can be told apart: one odd world must never stop the rest from opening)
    const kinds = (Array.isArray(w.customTypes) ? w.customTypes : []).filter((c) => typeof c?.id === 'string')
    for (const c of kinds) customSlug.delete(`${w.id}/${c.id}`)
    assign(
      kinds.map((c) => ({ ...c, createdAt: 0 })),
      (c) => c.many ?? c.one,
      (c, s) => {
        customSlug.set(`${w.id}/${c.id}`, s)
        customBySlug.set(`${w.id}/${s}`, c.id)
      },
    )
  })
  saveAliases(aliases)
  // Which look each world was given, for the page and for public/look.js (which finds the world by these same names).
  keepWorldLooks(worlds)
  changed()
}

/**
 * Loads world names before the app starts and keeps them up to date. Only the reading may fail (the
 * app is not started then, src/main.tsx): a short address that can't be worked out never locks
 * anyone out of their worlds, whose long addresses still open them.
 */
export async function startPaths() {
  const worlds = await db.worlds.toArray()
  try {
    setWorlds(worlds)
  } catch (err) {
    console.warn('The short addresses could not be worked out', err)
  }
  liveQuery(() => db.worlds.toArray()).subscribe({ next: setWorlds, error: () => {} })
}

/** Called with the open world's pages, so links to them can use names. */
export function setPages(worldId: string, pages: Entity[]) {
  const aliases = readAliases(pageAliasesKey(worldId))
  for (const [slug, id] of Object.entries(aliases)) if (!pageBySlug.has(`${worldId}/${slug}`)) pageBySlug.set(`${worldId}/${slug}`, id)
  // Addresses from before pages ended in a bit of their id ("gate-guard-2") still open the page they
  // would have meant, unless that address is a page's own now.
  assign(pages, (e) => e.name, (e, slug) => {
    if (!pageBySlug.has(`${worldId}/${slug}`)) pageBySlug.set(`${worldId}/${slug}`, e.id)
  })
  for (const e of pages) pageByShort.set(`${worldId}/${shortId(e.id)}`, e.id)
  let fresh = false
  assignPages(pages, (e, slug) => {
    if (pageSlug.get(e.id) !== slug) fresh = true
    pageSlug.set(e.id, slug)
    pageBySlug.set(`${worldId}/${slug}`, e.id)
    if (aliases[slug] !== e.id) aliases[slug] = e.id
  })
  if (fresh) {
    saveAliases(aliases, pageAliasesKey(worldId))
    changed()
  }
}

/** The world's id, from its name or its id in the address. */
export const resolveWorld = (param: string) => {
  const id = worldBySlug.get(param)
  // A current name wins over an old one that has since gone to another world.
  if (id && worldSlug.get(id) !== undefined) return id
  if (worldSlug.has(param)) return param
  // A world's id opens a player's copy of it on their device ("member-" + the id, cloud/players.ts),
  // and a copy's id opens the GM's own world: so one copied link works for the GM and every player.
  const other = param.startsWith('member-') ? param.slice(7) : `member-${param}`
  if (!id && worldSlug.has(other)) return other
  return id ?? param
}

/**
 * A link to a page that works on anyone's device: the GM's, and every player's who has joined the
 * world (their copy finds the world and the page by the GM's ids, see resolveWorld and idHere).
 * The app tidies it into names once it opens. `cloudId` is the world's id on the server.
 */
export function shareablePageLink(cloudId: string, entityId: string) {
  const path = `/w/${cloudId}/p/${entityId.replace(COPY_TAIL, '')}`
  // The desktop app and the old GitHub Pages copy have addresses of their own: the link is for the web app.
  const site = hashRouting || typeof window === 'undefined' ? 'https://wardedatlas.com' : window.location.origin
  return site + path
}
/**
 * The page an address names. One ending in a bit of a page's id finds that page even when this copy
 * of the world calls it something else (a player's device, where an older GM-only page with the same
 * name doesn't exist, gives it the plain name).
 */
export function resolvePage(worldId: string, param: string) {
  const id = pageBySlug.get(`${worldId}/${param}`)
  if (id) return id
  const tail = param.match(/-([0-9a-z]{6})$/)?.[1]
  return (tail && pageByShort.get(`${worldId}/${tail}`)) || param
}
export const resolveCustom = (worldId: string, param: string) => customBySlug.get(`${worldId}/${param}`) ?? param

/**
 * The tail every id carries in a player's copy of a world ("…@m1a2b3c4d" in a joined world,
 * "…@Ab3xY9_k" in a wiki link's copy), so the copy never collides with the GM's own world when both
 * are on one device. Empty for a world of your own.
 */
export const copyTail = (from: { token?: string; memberOf?: string } | undefined | null) =>
  from?.memberOf ? `@m${from.memberOf.slice(0, 8)}` : from?.token ? `@${from.token.slice(0, 8)}` : ''
const COPY_TAIL = /@(?:m[0-9a-f]{8}|[\w-]{8})$/

/**
 * An id from an address, as this copy of the world keeps it: another copy's tail comes off and
 * this copy's own (`tail`, see copyTail) goes on. Maps, campaigns and sessions have their id in the
 * address, so this is what lets the GM's link to a map open on a player's phone, and a player's
 * link open for the GM.
 */
export const idHere = (id: string, tail: string) => id.replace(COPY_TAIL, '') + tail

/** The world an address is in, as the address names it (its screens, its table screens, its printed pages), or undefined outside one. public/look.js reads addresses the same way. */
export function worldInAddress(): string | undefined {
  const at = hashRouting ? window.location.hash.slice(1) : window.location.pathname
  return /^\/(?:w|screen|master)\/([^/?#]+)/.exec(at)?.[1]
}

export const worldPath = (worldId: string) => `/w/${worldSlug.get(worldId) ?? worldId}`
/** The table screen (for a TV, or a player's own laptop): a window of its own, outside the world's menus. */
export const screenPath = (worldId: string) => `/screen${worldPath(worldId).slice(2)}`
/** The master screen (a touchscreen in the middle of the table, src/masterScreen.tsx): a window of its own, outside the world's menus, only for the GM. */
export const masterPath = (worldId: string) => `/master${worldPath(worldId).slice(2)}`
/** A player's questions for the GM: a part of their Journal (`/questions` is the GM's Inbox, and sends a player here). */
export const askGmPath = (worldId: string) => `${worldPath(worldId)}?tab=journal&at=questions`
export const pagePath = (worldId: string, entityId: string) => `${worldPath(worldId)}/p/${pageSlug.get(entityId) ?? entityId}`
/** The Stories screen, one story (its id is in the address, like a map's), or one chapter of it. */
export const storyPath = (worldId: string, storyId?: string, chapterId?: string) =>
  `${worldPath(worldId)}/stories${storyId ? `/${storyId}${chapterId ? `?ch=${chapterId}` : ''}` : ''}`
export function typePath(worldId: string, type: string, customId?: string) {
  const section = TYPE_SLUGS[type as EntityType] ?? type
  if (type !== 'custom' || !customId) return `${worldPath(worldId)}/${section}`
  return `${worldPath(worldId)}/${section}/${customSlug.get(`${worldId}/${customId}`) ?? customId}`
}

/** The pages the last import brought in, together in a table (src/newPages.tsx). */
export const newPagesPath = (worldId: string) => `${worldPath(worldId)}/everything?new=1`

/**
 * The tidy form of an address inside a world: names instead of codes, section words instead of
 * "type/…". Undefined when it's already tidy (or not a world address).
 */
export function tidyPath(pathname: string): string | undefined {
  const m = pathname.match(/^\/w\/([^/]+)(\/.*)?$/)
  if (!m) return
  const worldId = resolveWorld(m[1])
  // Anything not found stays as it was, so an address that matches nothing can't bounce around.
  const world = worldSlug.get(worldId) ?? m[1]
  let rest = m[2] ?? ''
  const page = rest.match(/^\/(?:e|p)\/([^/]+)(.*)$/)
  const type = rest.match(/^\/type\/([^/]+)(?:\/([^/]+))?\/?$/)
  const custom = (id: string) => customSlug.get(`${worldId}/${resolveCustom(worldId, id)}`) ?? id
  if (page) rest = `/p/${pageSlug.get(resolvePage(worldId, page[1])) ?? page[1]}${page[2]}`
  else if (type?.[1] === 'custom' && type[2]) rest = `/other/${custom(type[2])}`
  else if (type && sectionType(type[1])) rest = `/${TYPE_SLUGS[sectionType(type[1])!]}`
  else if (rest.startsWith('/other/')) rest = `/other/${custom(rest.slice(7).replace(/\/$/, ''))}`
  else if (Object.hasOwn(TAB_WORDS, rest.replace(/^\/|\/$/g, ''))) rest = `/${TYPE_SLUGS[TAB_WORDS[rest.replace(/^\/|\/$/g, '')]]}`
  const tidy = `/w/${world}${rest}`
  return tidy !== pathname ? tidy : undefined
}

/** An href for a link outside the router's own links (raw HTML). */
export const hrefFor = (path: string) => (hashRouting ? `#${path}` : path)

/** Moves an old "#/…" address into the address itself. True if there was one to move. */
function moveHashLink() {
  const { hash, search } = window.location
  if (!hash.startsWith('#/')) return false
  const inner = hash.slice(1)
  const q = inner.indexOf('?')
  const path = q < 0 ? inner : inner.slice(0, q)
  const params = new URLSearchParams(q < 0 ? '' : inner.slice(q))
  for (const [k, v] of new URLSearchParams(search)) if (!params.has(k)) params.set(k, v)
  const query = params.toString()
  window.history.replaceState(null, '', path + (query ? `?${query}` : ''))
  return true
}

/**
 * Old links have the address after a "#/" (wardedatlas.com/#/join/…). Moves that into the address
 * itself before the app starts, so the router sees it. An old link pasted into a tab that already
 * has the app open only changes the part after the "#" (the page doesn't reload), so it's moved
 * then too, and the router told. The desktop app still uses "#/" addresses, so it's left alone.
 */
export function upgradeHashLink() {
  if (hashRouting) return
  moveHashLink()
  window.addEventListener('hashchange', () => {
    if (moveHashLink()) window.dispatchEvent(new PopStateEvent('popstate'))
  })
}

/** Goes to an address from outside the router (after signing in, say). */
export function goToPath(path: string) {
  if (hashRouting) {
    window.location.hash = path
    return
  }
  window.history.pushState(null, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

/** Where the router is right now, as "/w/…?…" (the part a link after sign-in should go back to). */
export const currentPath = () => (hashRouting ? window.location.hash.slice(1) || '/' : window.location.pathname + window.location.search)
