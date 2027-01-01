import { useMemo } from 'react'
import { Image } from '@phosphor-icons/react'
import { changeEntity, db, type Entity, type Session, type World } from './db'
import { eachText, heldInAll, showPictures } from './heldPictures'
import { Help } from './help'
import { Ico } from './icons'
import { onePress } from './onePress'
import { sure } from './review'
import { toast } from './undo'

const pictures = (n: number) => (n === 1 ? 'one picture' : `${n} pictures`)

/** The tables whose rows hold text of the world's. */
const WITH_TEXT = ['entities', 'sessions', 'campaigns', 'pins', 'boards'] as const

/** Shows every picture held back anywhere in the world, once the GM has said yes to how many there are. */
async function showEverywhere(worldId: string) {
  let n = heldInAll(await db.worlds.get(worldId))
  for (const t of WITH_TEXT) n += heldInAll(await db.table(t).where({ worldId }).toArray())
  const yes = await sure({
    title: `Show ${pictures(n)} from other websites?`,
    note: 'Everyone who opens a page with one fetches it from its website, which can tell that it was opened, and when. You can’t turn them all back into links in one go.',
    confirm: 'Show them',
  })
  if (!yes) return
  await db.transaction('rw', [db.worlds, ...WITH_TEXT.map((t) => db.table(t))], async () => {
    const show = <T extends object>(row: T) => {
      if (!heldInAll(row)) return
      Object.assign(row, eachText(row, showPictures), 'updatedAt' in row ? { updatedAt: Date.now() } : {})
    }
    for (const t of WITH_TEXT) await db.table(t).where({ worldId }).modify(show)
    await db.worlds.where('id').equals(worldId).modify(show)
  })
  toast('Pictures from other websites show now, everywhere in this world.')
}

/**
 * On a page (or a session) whose text came out of someone else's file, for the GM: its pictures from
 * other websites show as links (src/heldPictures.ts), and here they are kept, on it or in the whole world.
 */
export function HeldPicturesBar({ world, page, session }: { world: World; page?: Entity; session?: Session }) {
  const row = page ?? session
  const n = useMemo(() => heldInAll(row), [row])
  if (!n || !row || world.shared) return null
  const change = (by: (text: string) => string) =>
    page
      ? changeEntity(page.id, (now) => eachText(now, by))
      : db.sessions
          .where('id')
          .equals(row.id)
          .modify((s) => void Object.assign(s, eachText(s, by)))
  const one = n === 1
  return (
    <div className="notice small held-pictures">
      <p>
        <Ico as={Image} /> {one ? 'One picture here is on another website' : `${n} pictures here are on other websites`}, and the text came from someone else’s file, so {one ? 'it shows' : 'they show'} as {one ? 'a link' : 'links'}. <Help topic="heldPictures" />
      </p>
      <div className="row wrap">
        <button
          onClick={() =>
            onePress(`held:${row.id}`, async () => {
              // Undo puts back the texts it changed, where nobody has written in them since.
              const were = new Map<string, string>()
              await change((text) => {
                const shown = showPictures(text)
                if (shown !== text) were.set(shown, text)
                return shown
              })
              toast(one ? 'The picture shows now.' : 'The pictures show now.', () => change((text) => were.get(text) ?? text))
            })
          }
        >
          Show {one ? 'it' : 'them'} here
        </button>
        <button onClick={() => onePress(`held:${world.id}`, () => showEverywhere(world.id))}>Show all in this world</button>
      </div>
    </div>
  )
}
