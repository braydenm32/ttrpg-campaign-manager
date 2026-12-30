import { useLiveQuery } from 'dexie-react-hooks'
import { Lock, Signpost } from '@phosphor-icons/react'
import { useWords } from './building'
import { db, isStoryPage, type Entity, type World } from './db'
import { Help } from './help'
import { Ico } from './icons'
import { onePress } from './onePress'
import { PagePicker } from './PagePicker'
import { byName } from './text'
import { toast } from './undo'

/**
 * “Start reading here” (the owner's answer to digest 2's question 3, 3.3a): one page the front of the
 * public wiki, and of the world saved as one web page, leads a reader to first. The mark is kept on the
 * page itself (`Entity.startHere`), never on the world: a world's own words go to everyone, so a page's id
 * kept there would go out even once that page was hidden. On the page, the mark goes wherever the page goes
 * and nowhere else. It holds the moment it was set, so if two devices each picked one, the newer stands.
 */
export function startPage<T extends Pick<Entity, 'startHere' | 'id'>>(pages: readonly T[]) {
  let at: T | undefined
  for (const e of pages) if (typeof e.startHere === 'number' && (!at || e.startHere > at.startHere! || (e.startHere === at.startHere && e.id < at.id))) at = e
  return at
}

/** Marks one page (or none, with ''), and gives back what the marks were. */
async function setStart(worldId: string, id: string) {
  const was: { id: string; startHere?: number }[] = []
  await db.transaction('rw', db.entities, async () => {
    for (const e of await db.entities.where({ worldId }).filter((x) => x.startHere !== undefined || x.id === id).toArray()) {
      was.push({ id: e.id, startHere: e.startHere })
      await db.entities.update(e.id, { startHere: e.id === id ? Date.now() : undefined, updatedAt: Date.now() })
    }
  })
  return async () => {
    await db.transaction('rw', db.entities, async () => {
      for (const w of was) await db.entities.update(w.id, { startHere: w.startHere, updatedAt: Date.now() })
    })
  }
}

/** The owner's picker, beside the public wiki link and the world as one web page. */
export function StartHere({ world }: { world: World }) {
  const words = useWords()
  const worldId = world.id
  const pages = useLiveQuery(() => db.entities.where({ worldId }).filter((e) => !e.template && !isStoryPage(e)).toArray().then(byName), [worldId])
  if (!pages) return null
  const now = startPage(pages)
  const open = pages.filter((e) => e.visibility === 'players')
  const pick = (id: string) =>
    onePress(`start-here-${worldId}`, async () => {
      if (id === (now?.id ?? '')) return
      const undo = await setStart(worldId, id)
      const name = pages.find((e) => e.id === id)?.name
      toast(name ? `Readers start with “${name}”.` : 'No page to start with now: readers see the lists.', undo)
    })
  return (
    <div className="start-here-pick" id="settings-start-here">
      <strong>
        <Ico as={Signpost} /> Start reading here <Help topic="startHere" />
      </strong>
      <p className="muted small">Pick a page for readers to open first. It stands at the top of the wiki’s front page, and of the saved web page.</p>
      {open.length || now ? (
        // (one still hidden stays in the box while it is picked, and says so below)
        <PagePicker entities={now && now.visibility !== 'players' ? [...open, now] : open} value={now?.id ?? ''} onPick={(id) => void pick(id)} placeholder={words.building ? 'Find a Public page…' : 'Find a page you’ve revealed…'} label="The page readers start with" make={false} />
      ) : (
        <p className="muted small">{words.building ? 'No page is Public yet. Once one is, you can pick it here.' : 'You haven’t revealed a page yet. Once you have, you can pick it here.'}</p>
      )}
      {now && now.visibility !== 'players' && (
        <p className="notice small">
          <Ico as={Lock} /> “{now.name}” is {words.building ? 'Private' : 'GM only'} now, so readers aren’t told about it. {words.building ? 'Make it public' : 'Reveal it'}, or pick another.
        </p>
      )}
    </div>
  )
}
