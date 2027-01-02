import { useState } from 'react'
import { Eye } from '@phosphor-icons/react'
import { db, saveEntity, type Entity, type Session } from './db'
import { Help } from './help'
import { Ico } from './icons'
import { onePress } from './onePress'
import { askToReveal, useReview } from './reveal'
import { dropRevealDays } from './revealDates'
import { featuredInPlay } from './sessions'
import { toast } from './undo'

/** The people who came up in play and whose pages are still the GM's alone, by name. */
export function metInPlay(session: Session, entities: Entity[]) {
  const inPlay = new Set(featuredInPlay(session))
  return entities.filter((e) => e.type === 'npc' && inPlay.has(e.id) && e.visibility !== 'players' && !e.template).sort((a, b) => a.name.localeCompare(b.name))
}

/** “Marta Hobb”, “Marta Hobb and Old Corin”, “Marta Hobb, Old Corin and 4 more”. */
export function theirNames(people: Pick<Entity, 'name'>[]) {
  const names = people.map((e) => e.name)
  const said = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names
  return said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said.at(-1)}` : said[0] ?? ''
}

/**
 * “They met Marta Hobb. Let players see their pages?” (JOURNEYS-9): a tick for each, none on to start, since a
 * person in a scene may have been somebody else to the players. The ticked ones go through the one review
 * every reveal goes through (`askToReveal`: the words players will read, what stays hidden, the warning that names
 * GM-only pages in the text), and never by a shorter road. One Undo.
 */
export function LetThemSee({ people }: { people: Entity[] }) {
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const { ask, dialog } = useReview()
  const ticked = people.filter((e) => picked.has(e.id))
  const reveal = async () => {
    // As they are saved now: the review reads out what would go, not what this list was drawn with.
    const list = (await db.entities.bulkGet(ticked.map((e) => e.id))).filter((e): e is Entity => !!e && e.visibility !== 'players')
    if (!list.length) return
    const ok = await askToReveal(ask, list, {
      title: list.length === 1 ? `Reveal “${list[0].name}” to players?` : `Reveal ${list.length} pages to players?`,
      note: 'Every player can read what is below from now on.',
      confirm: 'Reveal to players',
    })
    // (the review covers the button, and only the writes are one press: turned down, it can be asked again at once)
    if (ok) await onePress('they-met', () => letSee(list))
  }
  const letSee = async (list: Entity[]) => {
    const daysBack = await dropRevealDays(list[0].worldId, list.map((e) => e.id))
    const before: Entity[] = []
    for (const e of list) {
      const now = await db.entities.get(e.id)
      if (!now || now.visibility === 'players') continue
      before.push(now)
      await saveEntity({ ...now, visibility: 'players', revealAt: undefined, updatedAt: Date.now() })
    }
    setPicked(new Set())
    toast(`${theirNames(before)}: players can read ${before.length === 1 ? 'the page' : 'their pages'} now.`, async () => {
      for (const b of before) await db.entities.update(b.id, { visibility: b.visibility, revealAt: b.revealAt, updatedAt: Date.now() })
      await daysBack()
    })
  }
  return (
    <div className="they-met">
      <ul>
        {people.map((e) => (
          <li key={e.id}>
            <label className="inline-check">
              <input
                type="checkbox"
                checked={picked.has(e.id)}
                onChange={(ev) => {
                  const next = new Set(picked)
                  if (ev.target.checked) next.add(e.id)
                  else next.delete(e.id)
                  setPicked(next)
                }}
              />{' '}
              <span>
                {e.name}
                {e.summary && <span className="muted"> · {e.summary.length > 70 ? `${e.summary.slice(0, 69).trimEnd()}…` : e.summary}</span>}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <button type="button" disabled={!ticked.length} onClick={() => void reveal()}>
        <Ico as={Eye} /> {ticked.length ? `Let players see ${ticked.length === 1 ? 'this page' : `these ${ticked.length} pages`}…` : 'Let players see…'}
      </button>{' '}
      <Help topic="theyMet" />
      {dialog}
    </div>
  )
}
