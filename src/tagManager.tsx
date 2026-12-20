import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Lock, Tag } from '@phosphor-icons/react'
import { useWords } from './building'
import { Modal } from './components'
import { db, isStoryPage, saveEntity, type Entity } from './db'
import { Help } from './help'
import { Ico } from './icons'
import { cleanTag, tagChanges, tagCounts, withoutTag, withRenamed, type TagList } from './tags'
import { toast } from './undo'
import { TagLink } from './tagLinks'
import './pageTable.css'

const count = (n: number) => `${n} ${n === 1 ? 'page' : 'pages'}`

/**
 * The tag manager: every tag in the world with how many pages have it, to rename (on every page at
 * once), fold into another (rename it to the other's name) or take off everywhere. The GM's own
 * tags are a list apart and stay apart: a GM-only tag is never turned into one players get.
 * Each change keeps a version of every page it touches and leaves an Undo.
 */
export function TagManagerButton({ worldId }: { worldId: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        <Ico as={Tag} /> Manage tags
      </button>
      {open && <TagManager worldId={worldId} onClose={() => setOpen(false)} />}
    </>
  )
}

function TagManager({ worldId, onClose }: { worldId: string; onClose: () => void }) {
  const words = useWords()
  // Stories and their chapters carry no tags of their own (they are on no list); templates do, and hand them on.
  const pages = useLiveQuery(() => db.entities.where({ worldId }).filter((e) => !isStoryPage(e)).toArray(), [worldId])
  const [editing, setEditing] = useState<{ list: TagList; tag: string; to: string }>()
  const [busy, setBusy] = useState(false)
  const [find, setFind] = useState('')

  const apply = async (list: TagList, change: (tags: string[]) => string[], said: (n: number) => string) => {
    if (!pages) return
    setBusy(true)
    try {
      const changes = tagChanges(pages, list, change)
      const before: Entity[] = []
      for (const c of changes) {
        const now = await db.entities.get(c.page.id)
        if (!now) continue
        before.push(now)
        const next = change(now[list] ?? [])
        await saveEntity({ ...now, [list]: list === 'gmTags' && !next.length ? undefined : next, updatedAt: Date.now() })
      }
      toast(said(before.length), async () => {
        for (const b of before) await db.entities.update(b.id, list === 'tags' ? { tags: b.tags, updatedAt: Date.now() } : { gmTags: b.gmTags, updatedAt: Date.now() })
      })
    } finally {
      setBusy(false)
      setEditing(undefined)
    }
  }
  const rename = (list: TagList, from: string, to: string, others: { tag: string }[]) => {
    const t = cleanTag(to)
    if (!t || t === from) return setEditing(undefined)
    const into = others.find((o) => o.tag !== from && o.tag.toLowerCase() === t.toLowerCase())
    return apply(
      list,
      (tags) => withRenamed(tags, from, into?.tag ?? t),
      (n) => (into ? `“${from}” folded into “${into.tag}” on ${count(n)}.` : `“${from}” is now “${t}” on ${count(n)}.`),
    )
  }

  const section = (list: TagList, title: string, tip: 'tagManager' | 'gmTags') => {
    const every = tagCounts(pages ?? [], list)
    if (list === 'gmTags' && !every.length) return null
    const looking = find.trim().toLowerCase()
    const tags = looking ? every.filter((t) => t.tag.toLowerCase().includes(looking)) : every
    return (
      <section>
        <h3>
          {list === 'gmTags' && <Ico as={Lock} />} {title} <Help topic={tip} keep />
        </h3>
        {tags.length === 0 ? (
          <p className="muted small">{every.length ? 'No tag of that name here.' : 'No tags yet. Add one on any page, or tick pages in a table and tag them together.'}</p>
        ) : (
          <ul className="tag-manager-list">
            {tags.map((t) => {
              const mine = editing?.list === list && editing.tag === t.tag
              return (
                <li key={t.tag} className="row wrap">
                  {mine ? (
                    <form
                      className="row wrap"
                      onSubmit={(e) => {
                        e.preventDefault()
                        void rename(list, t.tag, editing.to, every)
                      }}
                    >
                      <input autoFocus value={editing.to} onChange={(e) => setEditing({ ...editing, to: e.target.value })} aria-label={`New name for the tag ${t.tag}`} list={`tags-${list}`} />
                      <button className="small primary" disabled={busy || !cleanTag(editing.to)}>
                        {every.some((o) => o.tag !== t.tag && o.tag.toLowerCase() === cleanTag(editing.to).toLowerCase()) ? 'Fold into it' : 'Rename'}
                      </button>
                      <button type="button" className="small" onClick={() => setEditing(undefined)}>
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <>
                      <TagLink worldId={worldId} tag={t.tag} onClick={onClose} />
                      <span className="muted small">{count(t.n)}</span>
                      <span className="tag-manager-tools">
                        <button type="button" className="link small" disabled={busy} onClick={() => setEditing({ list, tag: t.tag, to: t.tag })} aria-label={`Rename the tag ${t.tag}`}>
                          Rename
                        </button>
                        <button
                          type="button"
                          className="link small danger"
                          disabled={busy}
                          onClick={() => apply(list, (tags) => withoutTag(tags, t.tag), (n) => `“${t.tag}” taken off ${count(n)}.`)}
                          aria-label={`Take the tag ${t.tag} off every page`}
                        >
                          Take off everywhere
                        </button>
                      </span>
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        <datalist id={`tags-${list}`}>
          {every.map((t) => (
            <option key={t.tag} value={t.tag} />
          ))}
        </datalist>
      </section>
    )
  }

  return (
    <Modal title="Tags in this world" onClose={onClose}>
      <div className="tag-manager help-keep">
        {!pages ? (
          <p className="muted">Reading the pages…</p>
        ) : (
          <>
            <input type="search" className="tag-manager-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a tag…" aria-label="Find a tag" />
            {section('tags', 'Tags', 'tagManager')}
            {section('gmTags', words.building ? 'Private tags' : 'GM-only tags', 'gmTags')}
          </>
        )}
        <div className="row end">
          <button type="button" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Modal>
  )
}
