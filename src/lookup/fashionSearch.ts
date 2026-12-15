import { plain } from '../realObjects'

/**
 * The Fashion History Timeline (Fashion Institute of Technology), asked live from this device: the
 * titles of what it has on some words, a line of each and a small picture, every one a link to the
 * Timeline itself in a new tab. Its text is CC BY-NC-SA and its pictures belong to museums, so nothing
 * of it is ever kept: not in a page, not in the world, not on the device. The picture is shown straight
 * from its server and the line is cut short. Where the app can't ask it (the Mac and iPhone apps: its
 * server doesn't answer them), Look it up falls back to the plain link.
 */

export const FASHION_API = 'https://fashionhistory.fitnyc.edu/wp-json/wp/v2/posts'
const SITE = 'https://fashionhistory.fitnyc.edu/'
const UPLOADS = `${SITE}wp-content/uploads/`

/** What kind of article it is, from the Timeline's own categories. */
const KINDS: Record<number, string> = {
  37: 'Dictionary',
  35: 'A painting, read closely',
  36: 'A garment, read closely',
  39: 'A decade',
  41: 'A year',
  43: 'Essay',
  38: 'A culture',
  42: 'A film, read closely',
  44: 'Designer',
  1: 'Blog',
}
const KIND_ORDER = [37, 39, 41, 36, 35, 38, 43, 42, 44, 1]

export interface FashionHit {
  title: string
  kind: string
  /** A line of the article, cut short. */
  line: string
  url: string
  thumb?: string
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const rendered = (v: unknown) => (isObj(v) && typeof v.rendered === 'string' ? v.rendered : '')

/** A picture's address, only when it is one of the Timeline's own uploads. */
function upload(v: unknown) {
  if (typeof v !== 'string' || !v.startsWith(UPLOADS) || v.length > 300) return undefined
  // (No climbing out of the uploads folder, spelt plainly or as %2e.)
  return /^[\w%./()+,@~-]+\.(jpe?g|png|webp|gif)$/i.test(v.slice(UPLOADS.length)) && !/\.\.|%2e/i.test(v) ? v : undefined
}

function thumbOf(post: Obj) {
  const media = isObj(post._embedded) ? post._embedded['wp:featuredmedia'] : undefined
  const first = Array.isArray(media) && isObj(media[0]) ? media[0] : undefined
  const sizes = first && isObj(first.media_details) && isObj(first.media_details.sizes) ? first.media_details.sizes : undefined
  for (const size of ['thumbnail', 'medium']) {
    const s = sizes?.[size]
    const url = isObj(s) ? upload(s.source_url) : undefined
    if (url) return url
  }
  return undefined
}

/** The Timeline's answer as results: only its own articles, as plain text. */
export function readFashion(answer: unknown): FashionHit[] {
  if (!Array.isArray(answer)) return []
  const out: FashionHit[] = []
  for (const post of answer.slice(0, 20)) {
    if (!isObj(post)) continue
    const url = typeof post.link === 'string' && post.link.startsWith(SITE) && post.link.length < 300 && !/[\s"'<>\\]/.test(post.link) ? post.link : ''
    const title = plain(rendered(post.title), 90)
    if (!url || !title) continue
    const text = rendered(post.excerpt)
    // Some articles answer with their page builder's code where a line should be: better none.
    const line = /^\s*(<p>)?\s*\[/.test(text) ? '' : plain(text, 170)
    const cats = Array.isArray(post.categories) ? post.categories : []
    const kind = KINDS[KIND_ORDER.find((id) => cats.includes(id)) ?? -1] ?? 'Article'
    out.push({ title, kind, line, url, thumb: thumbOf(post) })
  }
  return out
}

export const fashionAddress = (words: string) =>
  `${FASHION_API}?search=${encodeURIComponent(words.replace(/\s+/g, ' ').trim().slice(0, 80))}&orderby=relevance&per_page=12&_fields=id,link,title,excerpt,categories,_links,_embedded&_embed=wp:featuredmedia`
