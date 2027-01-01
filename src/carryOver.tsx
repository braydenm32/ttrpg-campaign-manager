import { useEffect, useRef, useState } from 'react'
import { ListChecks } from '@phosphor-icons/react'
import { db, type CheckItem, type Encounter, type PrepScene, type Session, type SessionPrep, type World } from './db'
import { broughtOf, changeBrought } from './sessions'
import { Ico } from './icons'
import { toast } from './undo'

/**
 * What a new session brought from the last one (the owner's answer 14a): a played session's
 * unplayed scenes, unfound clues and fights not yet fought come with the next session, and a card at
 * the top of its Prepare names them, each ticked, to keep or take off. Which things came is the GM's
 * own note, gmScreen.brought (src/sessions.ts: `changeBrought`), so it follows the GM to another
 * device and never reaches players; it goes once the card is answered (Undo puts it back).
 */

/** A thing brought, by its name as the GM wrote it (without the “(from #8)” the copy carries). */
const nameOf = (x: CheckItem | Encounter) => ('text' in x ? x.text : x.name).replace(/\s*\(from #\d+\)$/, '')
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const sum = (scenes: number, clues: number, fights: number) =>
  [scenes && count(scenes, 'scene'), clues && count(clues, 'clue'), fights && count(fights, 'fight')].filter(Boolean).join(', ')

interface Group {
  label: string
  items: { id: string; name: string }[]
}

/** How many the card lists before “Show all” (SESSION-36: a long night can leave twenty-five). */
const SHOWN = 10

/** The ticked list: scenes, clues and fights, each with a tick (all ticked to start with). */
function CarryList({ groups, off, setOff }: { groups: Group[]; off: Set<string>; setOff: (s: Set<string>) => void }) {
  const flip = (id: string) => {
    const next = new Set(off)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setOff(next)
  }
  const [all, setAll] = useState(false)
  const total = groups.reduce((n, g) => n + g.items.length, 0)
  // (one or two more than ten are simply shown)
  const folds = total > SHOWN + 2
  let room = folds && !all ? SHOWN : total
  const shown = groups.map((g) => {
    const items = g.items.slice(0, room)
    room -= items.length
    return { label: g.label, of: g.items.length, items }
  })
  return (
    <div className="carry-list">
      {shown
        .filter((g) => g.items.length)
        .map((g) => (
          <fieldset key={g.label}>
            <legend>
              {g.label}
              {folds && ` (${g.of})`}
            </legend>
            {g.items.map((x) => (
              <label key={x.id} className="carry-item">
                <input type="checkbox" checked={!off.has(x.id)} onChange={() => flip(x.id)} />
                <span>{x.name}</span>
              </label>
            ))}
          </fieldset>
        ))}
      {folds && (
        <p className="small">
          <button type="button" className="link" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${total}`}
          </button>
          {!all && <span className="muted"> {total - SHOWN} more aren’t listed here.</span>}
        </p>
      )}
    </div>
  )
}

/** The plan without the things in `drop` (a scene keeps its card, but not a fight taken off). */
function without(prep: SessionPrep, drop: Set<string>): SessionPrep {
  return {
    ...prep,
    scenes: prep.scenes
      .filter((x) => !drop.has(x.id))
      .map((x) => {
        if (!x.encounterId || !drop.has(x.encounterId)) return x
        const rest: PrepScene = { ...x }
        delete rest.encounterId
        return rest
      }),
    clues: prep.clues.filter((x) => !drop.has(x.id)),
    encounters: prep.encounters.filter((x) => !drop.has(x.id)),
  }
}

/**
 * Undo: each thing taken off goes back after the thing that stood before it (the first of the list
 * when none of those is left), and the scenes' fights back on them. Anything changed, added or put
 * in another order since stays as it is.
 */
function putBack(now: SessionPrep, before: SessionPrep, drop: Set<string>): SessionPrep {
  const merge = <T extends { id: string }>(cur: T[], old: T[], fix: (c: T, o: T) => T = (c) => c) => {
    const was = new Map(old.map((x) => [x.id, x]))
    const out = cur.map((c) => (was.has(c.id) ? fix(c, was.get(c.id)!) : c))
    old.forEach((o, i) => {
      if (!drop.has(o.id) || out.some((x) => x.id === o.id)) return
      let at = 0
      for (let j = i - 1; j >= 0; j--) {
        const k = out.findIndex((x) => x.id === old[j].id)
        if (k >= 0) {
          at = k + 1
          break
        }
      }
      out.splice(at, 0, o)
    })
    return out
  }
  return {
    ...now,
    scenes: merge(now.scenes, before.scenes, (c, o) => (o.encounterId && drop.has(o.encounterId) && !c.encounterId ? { ...c, encounterId: o.encounterId } : c)),
    clues: merge(now.clues, before.clues),
    encounters: merge(now.encounters, before.encounters),
  }
}

/**
 * On a session that brought things from the last one, a card at the top of Prepare that names them,
 * each ticked, with “Keep these” and “Start clean” (both with Undo). It stays until it is answered,
 * or until everything it names has been taken off by hand.
 */
export function BroughtCard({ session, world }: { session: Session; world: World }) {
  const brought = broughtOf(world, session.id)
  const [off, setOff] = useState<Set<string>>(() => new Set())
  const prep = session.prep
  const scenes = prep?.scenes.filter((x) => brought?.scenes.includes(x.id)) ?? []
  const clues = prep?.clues.filter((x) => brought?.clues.includes(x.id)) ?? []
  const fights = prep?.encounters.filter((x) => brought?.fights.includes(x.id)) ?? []
  const all = [...scenes, ...clues, ...fights].map((x) => x.id)
  // Everything it named taken off by hand: the note goes too. Only once this card has shown some of
  // it: on another device the note can arrive a moment before the plan it names, and taking it away
  // then would take the card away everywhere. Looked at again as saved, since the world and the
  // session can come in a moment apart on this device too, as on an Undo.
  const shown = useRef('')
  useEffect(() => {
    if (all.length) shown.current = session.id
  })
  const gone = !!brought && !all.length
  useEffect(() => {
    if (!gone || shown.current !== session.id) return
    void (async () => {
      const p = (await db.sessions.get(session.id))?.prep
      const ids = new Set([...(p?.scenes ?? []), ...(p?.clues ?? []), ...(p?.encounters ?? [])].map((x) => x.id))
      await changeBrought(world.id, session.id, (now) => (now && [...now.scenes, ...now.clues, ...now.fights].some((id) => ids.has(id)) ? now : undefined))
    })()
  }, [gone, world.id, session.id])
  if (!brought || !prep || !all.length) return null
  const from = `#${brought.from}`

  const answer = async (drop: Set<string>, words: string) => {
    const before = (await db.sessions.get(session.id))?.prep
    if (!before) return
    if (drop.size) await db.sessions.update(session.id, { prep: without(before, drop) })
    await changeBrought(world.id, session.id, () => undefined)
    setOff(new Set())
    toast(words, async () => {
      const now = (await db.sessions.get(session.id))?.prep
      if (now && drop.size) await db.sessions.update(session.id, { prep: putBack(now, before, drop) })
      await changeBrought(world.id, session.id, () => brought)
    })
  }
  const kept = all.filter((id) => !off.has(id)).length

  return (
    <section className="card carry-card" aria-label="Brought from the last session">
      <h2>
        <Ico as={ListChecks} /> Brought from {from}{brought.title.trim() ? ` ${brought.title.trim()}` : ''}: {sum(scenes.length, clues.length, fights.length)}
      </h2>
      <p className="muted small">
        {from} left these unplayed, so they came with this session, marked “(from {from})”. Untick any you don’t want and press Keep these, or Start clean to take them all off.
      </p>
      <CarryList
        groups={[
          { label: 'Scenes', items: scenes.map((x) => ({ id: x.id, name: nameOf(x) })) },
          { label: 'Clues', items: clues.map((x) => ({ id: x.id, name: nameOf(x) })) },
          { label: 'Fights', items: fights.map((x) => ({ id: x.id, name: nameOf(x) })) },
        ]}
        off={off}
        setOff={setOff}
      />
      <div className="row wrap carry-buttons">
        <button className="primary" onClick={() => void answer(new Set(off), kept === all.length ? `Kept everything brought from ${from}.` : `Kept ${kept} of the ${count(all.length, 'thing')} brought from ${from}.`)}>
          Keep these
        </button>
        <button onClick={() => void answer(new Set(all), `Took off the ${count(all.length, 'thing')} brought from ${from}.`)}>Start clean</button>
      </div>
    </section>
  )
}
