import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { Entity } from './db'
import { worldPath } from './paths'

/**
 * Tags as links (PAGES-5): a tag on a page, in a list's table or in Manage tags opens Everything with
 * every page of any kind that has it (`?tag=`). The GM's own tags are found only by the GM: Everything
 * reads them only in the GM's view, and players never have them.
 */
export const tagPath = (worldId: string, tag: string) => `${worldPath(worldId)}/everything?tag=${encodeURIComponent(tag)}`

/** Whether a page has the tag (any case), its GM-only tags counted only for the GM. */
export function hasTag(e: Pick<Entity, 'tags' | 'gmTags'>, tag: string, isGM: boolean) {
  const t = tag.trim().toLowerCase()
  return [...e.tags, ...(isGM ? (e.gmTags ?? []) : [])].some((x) => x.toLowerCase() === t)
}

/** One tag chip that opens every page with the tag. */
export function TagLink({ worldId, tag, className = 'tag', title, children, onClick }: { worldId: string; tag: string; className?: string; title?: string; children?: ReactNode; onClick?: () => void }) {
  return (
    <Link className={`${className} tag-link`} to={tagPath(worldId, tag)} title={title ?? `Every page tagged “${tag}”`} onClick={onClick}>
      {children ?? tag}
    </Link>
  )
}
