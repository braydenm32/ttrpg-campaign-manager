import { useEffect, useRef, useState } from 'react'
import { BookOpenText, MagnifyingGlass } from '@phosphor-icons/react'
import { blankEntity, db, type Combatant, type Entity, type LecternState } from './db'
import { addCombatants, fieldOf, fromEntity, numberFrom } from './encounters'
import { Help } from './help'
import { Ico } from './icons'
import { LookupError, pageBody, read, search, type Hit } from './lookup/fetch'
import { sourcesFor } from './lookup/sources'
import { Markdown } from './Markdown'
import { toast } from './undo'

/**
 * Game-system packs in the fight list: monsters from the game's own open rules (the D&D SRD on
 * Open5e, the Pathfinder and Starfinder core books and the Daggerheart SRD that come with the app),
 * added to the Lectern's Initiative with their HP and defence filled in, and their whole stat block a
 * tap away on the fighter.
 *
 * Each monster added is a page: one already in the world with the same name is used as it is, or a
 * new GM-only person page is made from the rules (the same page Look it up makes), so the stat block,
 * its credit line and anything the GM writes on it stay with the world.
 */

/** The kinds of thing in the rules that can join a fight. */
export const FIGHTER_KINDS = /^(monster|creature|adversary|hazard)$/i

/** The game's sources that hold monsters: the rules that come with the app (but for those with no foes in them, Blades in the Dark's), and Open5e. */
export const monsterSources = (system: string | undefined) => sourcesFor(system ?? '').filter((s) => (s.kind === 'bundled' && s.foes !== false) || s.kind === 'open5e')

/** A fighter's defence where the page has no AC: Daggerheart adversaries have a Difficulty. */
const defenceOf = (e: Entity) => fieldOf(e, /^(difficulty|dc)$/i)

/** The combatant a page from the rules makes, a foe. */
export function fighterFrom(e: Entity): Omit<Combatant, 'id'> {
  const c = fromEntity(e)
  const ac = c.ac || defenceOf(e)
  return { ...c, ac: ac || undefined, side: 'foe' }
}

/** Finds the page for a monster: one with that name already in the world, else a new GM-only page made from the rules. */
async function pageFor(worldId: string, hit: Hit): Promise<{ page: Entity; made: boolean }> {
  const name = hit.title.trim().toLowerCase()
  // Read from the database, not the list on screen, which can be a moment behind the page just made.
  const same = (await db.entities.where('[worldId+type]').equals([worldId, 'npc']).toArray()).find((e) => !e.template && e.name.trim().toLowerCase() === name)
  if (same) return { page: same, made: false }
  const found = await read(hit)
  const page = blankEntity(worldId, 'npc', found.title)
  page.summary = found.summary
  page.body = pageBody(found)
  page.fields = found.fields
  await db.entities.add(page)
  return { page, made: true }
}

/**
 * "Add from the rules": search the game's monsters and put them into the fight. At the Lectern `edit`
 * puts them in the running fight; on Prepare `onAdd` puts them in the planned one.
 */
export function AddFromRules({ worldId, system, edit, onAdd }: { worldId: string; system: string | undefined; edit?: (fn: (l: LecternState) => void) => unknown; onAdd?: (page: Entity, count: number, ac?: string) => unknown }) {
  const sources = monsterSources(system)
  const [open, setOpen] = useState(false)
  const [words, setWords] = useState('')
  const [count, setCount] = useState(1)
  const [hits, setHits] = useState<Hit[]>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  // A second tap before the first is done would make the page twice.
  const adding = useRef(false)

  useEffect(() => {
    const q = words.trim()
    if (!open || q.length < 2) {
      setHits(undefined)
      return
    }
    let live = true
    const t = setTimeout(() => {
      Promise.allSettled(sources.map((s) => search(s, q, undefined, FIGHTER_KINDS))).then((got) => {
        if (!live) return
        const ok = got.flatMap((g) => (g.status === 'fulfilled' ? g.value : []))
        const failed = got.some((g) => g.status === 'rejected')
        setHits(ok.slice(0, 12))
        setError(failed && !ok.length ? 'Couldn’t reach the rules. Check you’re online, or type the numbers in below.' : '')
      })
    }, 250)
    return () => {
      live = false
      clearTimeout(t)
    }
    // sources come from the system: a new list each render, the same ids.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [words, open, system])

  if (!sources.length) return null

  const add = async (hit: Hit) => {
    if (adding.current) return
    adding.current = true
    setBusy(hit.title)
    try {
      const { page, made } = await pageFor(worldId, hit)
      const c = fighterFrom(page)
      await onAdd?.(page, count, c.ac)
      await edit?.((l) =>
        addCombatants(
          l,
          Array.from({ length: count }, () => ({ ...c, conditions: [] })),
        ),
      )
      toast(`${count > 1 ? `${count} × ` : ''}${page.name} joined the fight.${made ? ' Their page is in People (GM only).' : ''}`)
    } catch (e) {
      setError(e instanceof LookupError ? 'Couldn’t reach the rules. Check you’re online and try again.' : (e as Error).message)
    } finally {
      adding.current = false
      setBusy('')
    }
  }

  if (!open)
    return (
      <button className="add-from-rules-open" onClick={() => setOpen(true)} title={`Search the monsters in ${sources.map((s) => s.name).join(' and ')} and add them with their stats`}>
        <Ico as={BookOpenText} /> Add from the rules
      </button>
    )

  return (
    <div className="add-from-rules">
      <div className="row wrap">
        <label className="row grow">
          <Ico as={MagnifyingGlass} />
          <input
            autoFocus
            type="search"
            value={words}
            onChange={(e) => setWords(e.target.value)}
            placeholder={`A monster from ${sources[0].name}`}
            aria-label="Search the rules for a monster"
          />
        </label>
        <label className="row small muted">
          How many
          <input className="count-input" type="number" min={1} max={20} value={count} onChange={(e) => setCount(Math.min(20, Math.max(1, Number(e.target.value) || 1)))} aria-label="How many to add" />
        </label>
        <button className="ghost" onClick={() => setOpen(false)}>
          Close
        </button>
        <Help topic="fromRules" keep />
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
      {hits && !hits.length && !error && <p className="muted small">Nothing by that name in the rules.</p>}
      {!!hits?.length && (
        <ul className="rules-hits">
          {hits.map((h) => (
            <li key={`${h.source.id}:${h.title}`} className="row">
              <span className="grow">
                <strong>{h.title}</strong> <span className="muted small">{h.kind}{hitLevel(h)}</span>
                {hitNumbers(h) && <span className="muted small"> · {hitNumbers(h)}</span>}
              </span>
              <button className="small" disabled={!!busy} onClick={() => void add(h)} aria-label={`Add ${h.title} to the fight`}>
                {busy === h.title ? 'Adding…' : 'Add'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** " 3" or " CR 3" after a result's kind: the first editions rate a foe by its CR. */
function hitLevel(h: Hit) {
  const f = h.bundled?.f.find((x) => /^(level|cr)$/i.test(x.key))
  return f ? ` ${/^cr$/i.test(f.key) ? 'CR ' : ''}${f.value}` : ''
}

/** "AC 16 · HP 6" for a result, where the rules say (Starfinder 1e has two: "EAC 13, KAC 15 · HP 20"). */
function hitNumbers(h: Hit) {
  const f = h.bundled?.f
  if (!f) return ''
  const get = (re: RegExp) => f.find((x) => re.test(x.key))?.value
  const ac = get(/^ac$/i)
  const difficulty = get(/^difficulty$/i)
  const hp = get(/^hp$/i)
  const eac = get(/^eac$/i)
  const kac = get(/^kac$/i)
  return [ac ? `AC ${ac}` : eac && kac ? `EAC ${eac}, KAC ${kac}` : difficulty && `Difficulty ${difficulty}`, hp && numberFrom(hp) !== null && `HP ${hp}`].filter(Boolean).join(' · ')
}

/** A fighter's whole stat block from their page, a tap away. Not for player characters (their page is their own). */
export function StatBlock({ page, entities, worldId }: { page: Entity | undefined; entities: Entity[]; worldId: string }) {
  const [shown, setShown] = useState(false)
  if (!page || page.type === 'pc' || (!page.body.trim() && !page.fields.length)) return null
  return (
    <details className="stat-block" onToggle={(e) => setShown((e.target as HTMLDetailsElement).open)}>
      <summary className="small">Stat block</summary>
      {shown && (
        <div className="stat-block-body">
          {page.fields.length > 0 && (
            <div className="tags small">
              {page.fields
                .filter((f) => f.value.trim() && f.value.length <= 40)
                .map((f) => (
                  <span key={f.key} className="field-chip">
                    {f.key} {f.value}
                  </span>
                ))}
            </div>
          )}
          {page.body.trim() && <Markdown text={page.body} entities={entities} worldId={worldId} showSecrets />}
        </div>
      )}
    </details>
  )
}
