/**
 * “Find a real object”: things that really exist, from two museums that give their pictures away
 * (the Smithsonian's 3D models and The Met's open-access collection, both CC0), to stand for a
 * thing in a made-up world. A search asks the museum from this device; the picture the GM picks is
 * copied into the world's files at 1280 px, and where it came from is written on the page as a
 * detail called Source, which links back to the museum (“Open in 3D”, “See it at the Met”) on
 * whatever device shows the page. A 3D model itself is never copied: it only opens in a new tab.
 *
 * Nothing here trusts what a museum sends: every address the app asks or shows is built again from
 * an id of a fixed shape (never the address in the answer), and text is cut to size and shown as text.
 * This file is the sums only (no screen, no database), so tests read it as it is.
 */

export type Museum = 'si3d' | 'met'

export interface RealObject {
  source: Museum
  /** The Smithsonian's model id (a uuid) or The Met's object number. */
  id: string
  title: string
  /** Where and when it is from, when the museum says (“Western European, ca. 1450”). */
  line?: string
  /** A small picture for the list. */
  thumb: string
  /** The pictures to copy, the best first: the next is tried when one can't be had. */
  pictures: string[]
  /** How the museum wants its gift named (“Gift of William H. Riggs, 1913”). */
  credit?: string
}

export const MUSEUMS: Record<Museum, { name: string; short: string; open: string; site: string; hint: string }> = {
  met: {
    name: 'The Metropolitan Museum of Art',
    short: 'The Met',
    open: 'See it at the Met',
    site: 'https://www.metmuseum.org/art/collection',
    hint: 'Swords, crowns, cups, keys, books, instruments: “reliquary”, “hunting horn”',
  },
  si3d: {
    name: 'Smithsonian 3D',
    short: 'Smithsonian 3D',
    open: 'Open in 3D',
    site: 'https://3d.si.edu',
    hint: 'Mostly bones, shells and fossils: “skull”, “tusk”, “claw”',
  },
}

/** Every address the app asks for an object or its picture (they are in LOOKUP_HOSTS, so in the security policy). */
export const OBJECT_APIS = ['https://3d-api.si.edu/api/v1.0/content/file/search', 'https://collectionapi.metmuseum.org/public/collection/v1.1/search', 'https://images.metmuseum.org/CRDImages/']

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const MET_ID = /^[1-9]\d{0,8}$/
/** A Met picture's place under CRDImages: its department's two letters, a size, a file name. */
const MET_FILE = /^([a-z]{2,3})\/(?:web-large|original)\/([^/?#\\]{1,120}\.(?:jpe?g|png))$/i

const SI_FILES = 'https://3d-api.si.edu/content/document/3d_package:'
const MET_FILES = 'https://images.metmuseum.org/CRDImages/'

/** The object's own page at the museum (for the Smithsonian, the model to turn around). */
export function museumPage(source: Museum, id: string) {
  if (source === 'si3d') return UUID.test(id) ? `https://3d-api.si.edu/voyager/3d_package:${id}` : undefined
  return MET_ID.test(id) ? `https://www.metmuseum.org/art/collection/search/${id}` : undefined
}

/** A numbered mark as its character; a straight apostrophe as a curly one; anything that isn't a character as a space. */
function character(code: number) {
  if (code === 39) return '’'
  if (code === 60 || code === 62) return ' '
  // Half of a character pair (0xD800 to 0xDFFF) by itself is no character, and a database won't keep it.
  if (code >= 0xd800 && code <= 0xdfff) return ' '
  try {
    return code > 31 && code < 0x110000 ? String.fromCodePoint(code) : ' '
  } catch {
    return ' '
  }
}

/** Words from a museum, as plain text of a sensible length (the Smithsonian's titles can hold tags). */
export function plain(v: unknown, most = 140) {
  if (typeof v !== 'string') return ''
  const text = v
    .replace(/<[^>]*>/g, ' ')
    // The few named marks museums use, and numbered ones (a curly quote is &#8217;); any other named one is a space.
    .replace(/&#(\d{1,10});|&#x([0-9a-f]{1,8});/gi, (_, d: string | undefined, h: string | undefined) => character(d ? Number(d) : parseInt(h!, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, '’')
    .replace(/&(?:nbsp|[lg]t);/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&[a-z]{2,8};/gi, ' ')
    .replace(/[<>]/g, ' ')
    // Control and invisible format characters (line ends, zero-width joiners, the marks that turn text round).
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  // Counted and cut by whole characters, leaving out any half of a pair that came by itself.
  const whole = Array.from(text).filter((ch) => {
    const code = ch.codePointAt(0) ?? 0
    return code < 0xd800 || code > 0xdfff
  })
  return whole.length > most ? `${whole.slice(0, most - 1).join('').trimEnd()}…` : whole.join('')
}

/** A Smithsonian model from its id and title: every address is made here, by rule. */
export function smithsonianObject(id: string, title: string): RealObject | undefined {
  if (!UUID.test(id)) return undefined
  const name = plain(title)
  if (!name || /^:/.test(name)) return undefined
  return {
    source: 'si3d',
    id,
    title: name,
    thumb: `${SI_FILES}${id}/scene-image-thumb.jpg`,
    pictures: [`${SI_FILES}${id}/scene-image-medium.jpg`, `${SI_FILES}${id}/scene-image-low.jpg`],
  }
}

/** A Met object from its number, title and the place of its picture under CRDImages (“aa/web-large/DT759.jpg”). */
export function metObject(id: string, title: string, file: string, line?: string, credit?: string): RealObject | undefined {
  const m = MET_FILE.exec(file)
  if (!MET_ID.test(id) || !m) return undefined
  const name = plain(title)
  if (!name) return undefined
  const at = (size: string) => `${MET_FILES}${m[1]}/${size}/${encodeURIComponent(m[2])}`
  return { source: 'met', id, title: name, line: plain(line, 90) || undefined, thumb: at('web-large'), pictures: [at('original'), at('web-large')], credit: plain(credit, 120) || undefined }
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

/** What the Smithsonian's file search sends (a row is one file of one model), as objects, each once. */
export function readSmithsonian(answer: unknown): RealObject[] {
  const rows = isObj(answer) && Array.isArray(answer.rows) ? answer.rows : []
  const seen = new Set<string>()
  const out: RealObject[] = []
  for (const row of rows.slice(0, 200)) {
    if (!isObj(row) || !isObj(row.content)) continue
    const id = typeof row.content.model_url === 'string' ? row.content.model_url.replace(/^3d_package:/, '') : ''
    const o = smithsonianObject(id, typeof row.title === 'string' ? row.title : '')
    if (!o || seen.has(o.id)) continue
    seen.add(o.id)
    out.push(o)
  }
  return out
}

/** One of The Met's objects as it answers for it: only one it says is public domain, with a picture on its own picture server. */
export function readMet(answer: unknown): RealObject | undefined {
  if (!isObj(answer) || answer.isPublicDomain !== true) return undefined
  const small = typeof answer.primaryImageSmall === 'string' ? answer.primaryImageSmall : ''
  if (!small.startsWith(MET_FILES)) return undefined
  let file: string
  try {
    file = decodeURIComponent(small.slice(MET_FILES.length))
  } catch {
    return undefined
  }
  const line = [plain(answer.culture, 50), plain(answer.objectDate, 40)].filter(Boolean).join(', ')
  return metObject(String(answer.objectID ?? ''), plain(answer.title) || plain(answer.objectName), file, line, plain(answer.creditLine, 120))
}

/** The numbers The Met's search found, and how many there are in all. */
export function readMetSearch(answer: unknown): { ids: string[]; total: number } {
  if (!isObj(answer) || !Array.isArray(answer.objectIDs)) return { ids: [], total: 0 }
  const ids = answer.objectIDs
    .slice(0, 40)
    .map((n) => String(n))
    .filter((n) => MET_ID.test(n))
  return { ids, total: typeof answer.total === 'number' && answer.total > 0 ? answer.total : ids.length }
}

/** How many a search shows at a time. */
export const OBJECTS_A_PAGE = 12

export class ObjectsError extends Error {}

/** A signal that ends with the caller's, or after a while by itself (AbortSignal.any is too new for older phones). */
export function endsBy(ms: number, signal?: AbortSignal) {
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), ms)
  const end = () => stop.abort()
  if (signal?.aborted) end()
  else signal?.addEventListener('abort', end, { once: true })
  return {
    signal: stop.signal,
    done: () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', end)
    },
  }
}

async function ask(url: string, signal?: AbortSignal): Promise<unknown> {
  const wait = endsBy(20_000, signal)
  try {
    let res: Response
    try {
      res = await fetch(url, { signal: wait.signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
    } catch {
      throw new ObjectsError('offline')
    }
    if (!res.ok) throw new ObjectsError(`status ${res.status}`)
    try {
      return await res.json()
    } catch {
      throw new ObjectsError('not json')
    }
  } finally {
    wait.done()
  }
}

/** The words as they go to a museum: no more than a short line of them. */
const asked = (words: string) => encodeURIComponent(words.replace(/\s+/g, ' ').trim().slice(0, 80))

/**
 * A search of one museum: a page of objects that have a picture free to copy, and whether there may
 * be more. The words go to that museum and nowhere else. Throws ObjectsError when it can't be asked.
 */
export async function searchObjects(source: Museum, words: string, from = 0, signal?: AbortSignal): Promise<{ objects: RealObject[]; next?: number }> {
  if (!words.trim()) return { objects: [] }
  const start = Math.max(0, Math.floor(from))
  if (source === 'si3d') {
    // Only a model that has a picture has a row here, so every one found can be used.
    const rows = OBJECTS_A_PAGE * 2
    const answer = await ask(`https://3d-api.si.edu/api/v1.0/content/file/search?q=${asked(words)}&file_type=jpg&file_quality=Thumb&rows=${rows}&start=${start}`, signal)
    const got = isObj(answer) && Array.isArray(answer.rows) ? answer.rows.length : 0
    return { objects: readSmithsonian(answer), next: got >= rows ? start + rows : undefined }
  }
  const found = readMetSearch(
    await ask(`https://collectionapi.metmuseum.org/public/collection/v1.1/search?q=${asked(words)}&hasImages=true&isPublicDomain=true&limit=${OBJECTS_A_PAGE}&offset=${start}`, signal),
  )
  // Each object is asked for by its number; one that can't be had just isn't in the list.
  const objects = await Promise.all(
    found.ids.slice(0, OBJECTS_A_PAGE).map((id) =>
      ask(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`, signal).then(readMet, (e) => {
        if (signal?.aborted) throw e
        return undefined
      }),
    ),
  )
  return { objects: objects.filter((o): o is RealObject => !!o), next: start + OBJECTS_A_PAGE < found.total && found.ids.length > 0 ? start + OBJECTS_A_PAGE : undefined }
}

/** The name of the detail a page keeps its picture's source in. */
export const SOURCE_KEY = 'Source'
export const isSourceKey = (key: string) => /^\s*(picture |image )?source\s*$/i.test(key)

/**
 * What the Source detail says: what the thing is, whose it is and that it is free to use, then the
 * museum's own address for it, which `sourceLink` reads back.
 */
export function sourceLine(o: RealObject) {
  const page = museumPage(o.source, o.id) ?? ''
  const what = [o.title, o.line].filter(Boolean).join(', ').replace(/[.\s]+$/, '')
  const whose = o.source === 'met' ? [MUSEUMS.met.name, o.credit].filter(Boolean).join(', ').replace(/[.\s]+$/, '') : 'Smithsonian Institution'
  return `${what}. ${whose} (public domain, CC0). ${page}`.trim()
}

export interface SourceLink {
  url: string
  /** “Open in 3D”, “See it at the Met”. */
  label: string
  museum: Museum
  /** The detail's words without the address. */
  words: string
}

const IN_SOURCE = /https:\/\/(?:3d-api\.si\.edu\/voyager\/3d_package:([0-9a-f-]{36})|www\.metmuseum\.org\/art\/collection\/search\/(\d{1,9}))(?![\w/:%-])/

/**
 * The museum link a Source detail's words hold, if they hold one: worked out from the words on
 * whatever device shows the page, and built again from the id in it, so only a museum's own page is
 * ever linked (anything else in a Source detail stays plain words).
 */
export function sourceLink(value: string): SourceLink | undefined {
  const m = IN_SOURCE.exec(value)
  if (!m) return undefined
  const museum: Museum = m[1] ? 'si3d' : 'met'
  const url = museumPage(museum, m[1] ?? m[2])
  if (!url) return undefined
  const words = (value.slice(0, m.index) + value.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim()
  return { url, label: MUSEUMS[museum].open, museum, words }
}

/** A page's details with this object's Source line: in place of an older museum line, else added. */
export function withSource<T extends { key: string; value: string; gm?: boolean }>(fields: T[], o: RealObject, make: (key: string, value: string) => T): T[] {
  const value = sourceLine(o)
  const at = fields.findIndex((f) => isSourceKey(f.key) && (!f.value.trim() || !!sourceLink(f.value)))
  if (at < 0) return [...fields, make(SOURCE_KEY, value)]
  // Made afresh, so nothing the old line carried (a link to a page, a date) stays on the new one; a lock does.
  return fields.map((f, i) => (i === at ? { ...make(f.key, value), ...(f.gm ? { gm: true } : {}) } : f))
}

/** The longest side a copied picture keeps. */
export const PICTURE_SIDE = 1280
/**
 * The most the app will download for one picture. Most of The Met's full-size ones are well under
 * this; one that is bigger is given up on part-way and its smaller copy is used instead, so a phone
 * is never asked to open a picture of tens of MB.
 */
export const PICTURE_MOST = 12 * 1024 * 1024

/** Whether an address is one of the two museums' picture servers, spelt as this file spells them. */
export function isMuseumPicture(url: string) {
  if (url.startsWith(SI_FILES)) return /^[0-9a-f-]{36}\/scene-image-(thumb|low|medium)\.jpg$/.test(url.slice(SI_FILES.length))
  if (url.startsWith(MET_FILES)) return /^[a-z]{2,3}\/(web-large|original)\/[^/?#\\]+$/i.test(url.slice(MET_FILES.length))
  return false
}

/** The picture's size once its longest side is at most PICTURE_SIDE. */
export function fitted(width: number, height: number, side = PICTURE_SIDE) {
  const scale = Math.min(1, side / Math.max(width, height, 1))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}
