import type { Entity } from './db'

/**
 * Tags across a world's pages, as sums: how often each is used, and what a page's tags become when
 * one is added, taken off, renamed or folded into another (src/tagManager.tsx, and the ticked pages
 * of a table, src/pageTablePicks.tsx). A page's ordinary tags go to players with the page; its
 * GM-only tags (`gmTags`) never do, so the two lists are never mixed.
 */

/** Which of a page's two lists of tags. */
export type TagList = 'tags' | 'gmTags'

/** A tag as it is kept: no spaces at the ends, one space inside, no "#" in front. */
export const cleanTag = (t: string) => wholeTag(t).slice(0, 60)
const wholeTag = (t: string) => t.replace(/\s+/g, ' ').trim().replace(/^#+\s*/, '')
/** Said after a tag too long to keep whole; empty for any other (PAGES-44). */
export const cutTag = (t: string) => (wholeTag(t).length > 60 ? ' A tag has room for 60 letters, so the end was left off.' : '')

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The tags with one more, unless the page already has it (in any letter case). */
export function withTag(tags: string[] | undefined, tag: string): string[] {
  const t = cleanTag(tag)
  const now = tags ?? []
  return !t || now.some((x) => same(x, t)) ? now : [...now, t]
}

/** The tags without this one (in any letter case). */
export const withoutTag = (tags: string[] | undefined, tag: string) => (tags ?? []).filter((x) => !same(x, tag))

/**
 * The tags with one renamed, in its old place. Renaming to a tag the page already has folds the two
 * into one, which is how two tags are merged. Unchanged pages give back the very same list.
 */
export function withRenamed(tags: string[] | undefined, from: string, to: string): string[] {
  const now = tags ?? []
  const t = cleanTag(to)
  if (!t || !now.some((x) => same(x, from))) return now
  const out: string[] = []
  for (const x of now) {
    const next = same(x, from) ? t : x
    if (!out.some((y) => same(y, next))) out.push(same(next, t) ? t : next)
  }
  return out
}

/** Every tag in use on these pages with how many have it, by name. Tags that differ only in letter case count as one, under the commonest spelling. */
export function tagCounts(pages: Pick<Entity, 'tags' | 'gmTags'>[], list: TagList = 'tags'): { tag: string; n: number }[] {
  const found = new Map<string, { spell: Map<string, number>; n: number }>()
  for (const p of pages) {
    const seen = new Set<string>()
    for (const raw of p[list] ?? []) {
      const key = raw.trim().toLowerCase()
      if (!key || seen.has(key)) continue
      seen.add(key)
      const f = found.get(key) ?? { spell: new Map(), n: 0 }
      f.n++
      f.spell.set(raw.trim(), (f.spell.get(raw.trim()) ?? 0) + 1)
      found.set(key, f)
    }
  }
  return [...found.values()]
    .map((f) => ({ tag: [...f.spell].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0], n: f.n }))
    .sort((a, b) => a.tag.localeCompare(b.tag, undefined, { sensitivity: 'base', numeric: true }))
}

/** The pages a change to their tags touches, each with its list as it will be. */
export function tagChanges<T extends Pick<Entity, 'id' | 'tags' | 'gmTags'>>(pages: T[], list: TagList, change: (tags: string[]) => string[]): { page: T; before: string[]; after: string[] }[] {
  return pages.flatMap((page) => {
    const before = page[list] ?? []
    const after = change(before)
    return after === before || JSON.stringify(after) === JSON.stringify(before) ? [] : [{ page, before, after }]
  })
}
