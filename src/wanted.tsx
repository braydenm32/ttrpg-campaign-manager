import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { blankEntity, db, isStoryPage, kindLabel, restoreDeletedPage, type Entity, type EntityType, type Session } from './db'
import { TypeIcon } from './icons'
import { toast } from './undo'
import { Help } from './help'
import { nameIndex } from './links'
import { pagePath, worldPath } from './paths'
import { openNewPage } from './pendingPages'
import { useWords } from './building'

/**
 * Wanted pages: names written as [[links]] that no page answers to yet. Clicking one of these
 * links (as the GM) offers to make the page; Home lists them all so none get forgotten.
 */

/** Page types offered when making a page from a missing link, most likely first. */
export const MAKE_TYPES: EntityType[] = ['npc', 'location', 'faction', 'item', 'quest', 'shop', 'event', 'deity', 'lore']


export interface Wanted {
  name: string
  /** Where it's mentioned: pages and sessions, by id and name. */
  in: { kind: 'page' | 'session'; id: string; title: string }[]
}

const LINK = /\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g

/** Every [[name]] in the world's pages and sessions that has no page, most mentioned first. */
export function wantedPages(entities: Entity[], sessions: Session[]): Wanted[] {
  const byName = nameIndex(entities)
  const found = new Map<string, Wanted>()
  const scan = (text: string | undefined, where: Wanted['in'][number]) => {
    for (const m of (text ?? '').matchAll(LINK)) {
      const name = m[1].trim()
      const key = name.toLowerCase()
      if (!key || byName.has(key)) continue
      const w = found.get(key) ?? { name, in: [] }
      if (!w.in.some((x) => x.id === where.id)) w.in.push(where)
      found.set(key, w)
    }
  }
  for (const e of entities) {
    if (e.template) continue
    const where = { kind: 'page' as const, id: e.id, title: e.name }
    for (const t of [e.body, e.gmNotes, e.summary, e.playerBody, ...(e.entries ?? [])]) scan(t, where)
  }
  for (const s of sessions) {
    const where = { kind: 'session' as const, id: s.id, title: `#${s.number} ${s.title}` }
    for (const t of [s.notes, s.happened, s.recap, s.lectern?.sceneText]) scan(t, where)
  }
  return [...found.values()].sort((a, b) => b.in.length - a.in.length || a.name.localeCompare(b.name))
}

/** A row of page types: pick one to make the page and open it. */
export function MakePageButtons({ worldId, name, onMade }: { worldId: string; name: string; onMade?: () => void }) {
  const navigate = useNavigate()
  return (
    <span className="make-page-buttons">
      {MAKE_TYPES.map((t) => (
        <button
          key={t}
          className="ghost small"
          title={`Make “${name}” a new ${kindLabel(t, worldId).one} page`}
          onClick={async () => {
            onMade?.()
            openNewPage(navigate, blankEntity(worldId, t, name.trim()))
          }}
        >
          <TypeIcon type={t} /> {kindLabel(t, worldId).one}
        </button>
      ))}
    </span>
  )
}

/**
 * The newest deleted version of a page this name answers to (by its name or another name), while the
 * page is still gone: it waits in Recently deleted (the page history on this device).
 */
function useDeletedPage(worldId: string, name: string) {
  return useLiveQuery(async () => {
    const key = name.trim().toLowerCase()
    const vs = (await db.history.where('[worldId+reason]').equals([worldId, 'deleted']).toArray()).filter(
      (v) => !v.entity.template && !isStoryPage(v.entity) && [v.entity.name, ...(v.entity.aliases ?? [])].some((n) => n.trim().toLowerCase() === key),
    )
    const newest = vs.sort((a, b) => b.at - a.at)[0]
    return newest && !(await db.entities.get(newest.entityId)) ? newest : null
  }, [worldId, name])
}

/**
 * The little card that opens on a missing link (the GM's view only): a page deleted under that name
 * can be restored from here; otherwise, or as well, make the page now, as one of the common types.
 */
export function MakePagePopover({ worldId, name, left, top, onClose }: { worldId: string; name: string; left: number; top: number; onClose: () => void }) {
  const deleted = useDeletedPage(worldId, name)
  const words = useWords()
  return (
    <>
      <div className="popover-backdrop" onClick={onClose} />
      <div className="link-peek make-page" style={{ left, top }} role="dialog" aria-label={deleted ? `${name} was deleted` : `Make a page for ${name}`}>
        <div>
          <div className="row spread">
            <strong>{deleted ? `“${deleted.entity.name}” was deleted` : `No page for “${name}” yet`}</strong>
            <button className="ghost small" onClick={onClose} aria-label="Close">
              ✕
            </button>
          </div>
          {deleted ? (
            <>
              <p className="muted small">
                It was deleted {new Date(deleted.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} and waits in Recently deleted. Restore brings it back with its links.
              </p>
              <p>
                <button
                  className="primary small"
                  onClick={async () => {
                    await restoreDeletedPage(deleted)
                    onClose()
                    toast(`“${deleted.entity.name}” is back.`)
                  }}
                >
                  Restore it
                </button>
              </p>
              <p className="muted small">Or make a new page with this name. It starts as {words.hidden}.</p>
            </>
          ) : (
            <p className="muted small">Make one now? It starts as {words.hidden}.</p>
          )}
          <MakePageButtons worldId={worldId} name={name} onMade={onClose} />
        </div>
      </div>
    </>
  )
}

/** Home's list of wanted pages, for the GM. */
export function WantedPages({ worldId, entities, sessions }: { worldId: string; entities: Entity[]; sessions: Session[] }) {
  const wanted = wantedPages(entities, sessions)
  const [open, setOpen] = useState<string>()
  if (!wanted.length) return null
  return (
    <section className="card wanted-pages">
      <h3>
        Wanted pages <span className="count">{wanted.length}</span> <Help topic="wantedPages" />
      </h3>
      <p className="muted small">Names you’ve linked with [[ ]] that don’t have a page yet.</p>
      <ul className="entity-list">
        {wanted.slice(0, 12).map((w) => (
          <li key={w.name}>
            <button className="link" onClick={() => setOpen(open === w.name ? undefined : w.name)} aria-expanded={open === w.name}>
              {w.name}
            </button>
            <span className="muted small">
              {' '}
              · in{' '}
              {w.in.slice(0, 3).map((x, i) => (
                <span key={x.id}>
                  {i > 0 && ', '}
                  <Link to={x.kind === 'page' ? pagePath(worldId, x.id) : `${worldPath(worldId)}/s/${x.id}`}>{x.title}</Link>
                </span>
              ))}
              {w.in.length > 3 && ` and ${w.in.length - 3} more`}
            </span>
            {open === w.name && (
              <div>
                <MakePageButtons worldId={worldId} name={w.name} />
              </div>
            )}
          </li>
        ))}
        {wanted.length > 12 && <li className="muted small">…and {wanted.length - 12} more</li>}
      </ul>
    </section>
  )
}
