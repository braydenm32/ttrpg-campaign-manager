import { Heart } from '@phosphor-icons/react'
import { useState } from 'react'
import { db, keepVersion, type Combatant, type Entity } from './db'
import { Ico } from './icons'
import { onePress } from './onePress'
import { HP_KEY } from './oneHp'
import { toast } from './undo'

/**
 * "Give them an HP detail", beside the words a fight shows when a player character's hit points stay
 * with the fight: writes the fight's own number on their page as a detail players can see, so from
 * then on the two are one number (src/oneHp.tsx).
 *
 * Only for a player character with no hit points detail at all, or an empty one players can see. One
 * whose only hit points are GM only is left alone and named: those are never copied to where players
 * read (docs/notes/session.md).
 */

const hpFields = (e: Entity) => e.fields.filter((f) => HP_KEY.test(f.key.trim()))
/** The GM keeps this character's hit points to themselves: never written for players. */
const keptByGm = (e: Entity) => hpFields(e).some((f) => f.gm)
/** No hit points detail, or only an empty one players can see. */
const canHave = (e: Entity) => e.type === 'pc' && !keptByGm(e) && hpFields(e).every((f) => !f.value.trim())

/** The fight's number as a page writes it: “9”, or “4 / 9” once they are hurt. */
function wordsFor(c: Combatant | undefined) {
  const hp = c?.hp ?? c?.maxHp
  if (hp == null) return undefined
  return c?.maxHp != null && c.maxHp !== hp ? `${hp} / ${c.maxHp}` : String(hp)
}

/** Writes the detail on each page (as it is now, not as it was on screen); says which got one, and how each page was. */
async function giveHp(give: { id: string; words: string }[]) {
  const done: { id: string; name: string; words: string; filled?: string }[] = []
  await db.transaction('rw', db.entities, db.history, async () => {
    for (const { id, words } of give) {
      const e = await db.entities.get(id)
      if (!e || !canHave(e)) continue
      await keepVersion(e, 'edit')
      const i = e.fields.findIndex((f) => HP_KEY.test(f.key.trim()))
      const fields = i < 0 ? [...e.fields, { key: 'HP', value: words }] : e.fields.map((f, n) => (n === i ? { ...f, value: words } : f))
      await db.entities.update(id, { fields, updatedAt: Date.now() })
      done.push({ id, name: e.name, words, filled: i < 0 ? undefined : e.fields[i].key })
    }
  })
  return done
}

/** Undo: takes the detail off again (or empties the one that was there). The fight keeps its numbers. */
async function takeHpBack(done: Awaited<ReturnType<typeof giveHp>>) {
  await db.transaction('rw', db.entities, async () => {
    for (const d of done)
      await db.entities.where('id').equals(d.id).modify((e) => {
        const i = e.fields.findLastIndex((f) => !f.gm && f.key === (d.filled ?? 'HP'))
        if (i < 0) return
        e.fields = d.filled ? e.fields.map((f, n) => (n === i ? { ...f, value: '' } : f)) : e.fields.filter((_, n) => n !== i)
        e.updatedAt = Date.now()
      })
  })
}

const names = (list: string[]) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`)

export function GiveHp({ pages, combatants }: { pages: Entity[]; combatants: Combatant[] }) {
  const [busy, setBusy] = useState(false)
  const give = pages.filter(canHave).map((e) => ({ id: e.id, name: e.name, words: wordsFor(combatants.find((c) => c.side === 'pc' && c.entityId === e.id)) }))
  const ready = give.filter((g): g is typeof g & { words: string } => g.words !== undefined)
  const blank = give.filter((g) => g.words === undefined)
  const kept = pages.filter((e) => e.type === 'pc' && keptByGm(e))
  if (!give.length && !kept.length) return null
  const press = () => {
    setBusy(true)
    void onePress(`give-hp:${ready.map((g) => g.id).join()}`, () => giveHp(ready))
      .then((done) => {
        if (done.length) toast(`${names(done.map((d) => d.name))} now ${done.length === 1 ? 'has' : 'have'} an HP detail that players can see.`, () => takeHpBack(done))
      })
      .finally(() => setBusy(false))
  }
  return (
    <>
      {ready.length > 0 && (
        <button className="small give-hp" onClick={press} disabled={busy} title="Writes the number in this list on their page, where players can see it. From then on it is the same number in both places.">
          <Ico as={Heart} /> Give them an HP detail
        </button>
      )}
      {(blank.length > 0 || kept.length > 0) && (
        <p className="small muted give-hp-why">
          {blank.length > 0 && `Type in the hit points of ${names(blank.map((g) => g.name))} above first, to give them one too. `}
          {kept.length > 0 && `The page of ${names(kept.map((e) => e.name))} has hit points marked GM only, so ${kept.length === 1 ? 'that one is' : 'those are'} left as ${kept.length === 1 ? 'it is' : 'they are'}.`}
        </p>
      )}
    </>
  )
}
