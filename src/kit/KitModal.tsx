import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Shuffle } from '@phosphor-icons/react'
import { db, type Entity, type World } from '../db'
import { Modal } from '../components'
import { Help } from '../help'
import { Ico } from '../icons'
import { TextArea } from '../stretch'
import { partyNames } from '../addParty'
import { localDate } from '../sessions'
import { toast } from '../undo'
import { dealFreshName, NAME_MOST, nameKey, surpriseFor } from './kitNames'
import { applyKitNames } from './renameKit'
import { closeKitCard as close } from './cardOpen'
import { ownWords } from '../errorWords'

/**
 * “Make it yours” itself (the owner's 22b and 24c), opened from the Desk's line (src/kit/KitCard.tsx),
 * which loads it only then: the kit's names, each with Surprise me, the party and the play date, one Undo.
 */
interface Row {
  id: string
  what: string
  role: string
  page: Entity
  value: string
}

export default function KitModal({ world, onClose }: { world: World; onClose: () => void }) {
  const kit = world.gmScreen?.kit
  const ids = (kit?.names ?? []).map((n) => n.id)
  const all = useLiveQuery(() => db.entities.where({ worldId: world.id }).toArray(), [world.id])
  const [values, setValues] = useState<Record<string, string>>({})
  const [party, setParty] = useState('')
  const [date, setDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [today] = useState(() => localDate())
  const byId = new Map((all ?? []).map((e) => [e.id, e]))
  const rows: Row[] = (kit?.names ?? []).flatMap((n) => {
    const page = byId.get(n.id)
    return page ? [{ id: n.id, what: n.what, role: n.role, page, value: values[n.id] ?? page.name }] : []
  })
  // Each box starts with the kit's own name (22b), once the pages are read.
  useEffect(() => {
    if (!all) return
    setValues((v) => (Object.keys(v).length ? v : Object.fromEntries(ids.flatMap((id) => (byId.get(id) ? [[id, byId.get(id)!.name]] : [])))))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all])
  if (!all) return null
  const named = (r: Row) => r.value.replace(/\s+/g, ' ').trim() || r.page.name
  const changed = rows.filter((r) => named(r) !== r.page.name.trim())
  // Two boxes with one name, or a name another page (not renamed here) already has.
  const keys = rows.map((r) => nameKey(named(r)))
  const twin = rows.find((r, i) => keys.indexOf(nameKey(named(r))) !== i)
  const leaving = new Set(changed.map((r) => r.page.id))
  const others = all.filter((e) => !leaving.has(e.id))
  const clash = changed.find((r) => others.some((e) => e.id !== r.id && !e.template && nameKey(e.name) === nameKey(named(r))))
  const blocker = twin ? `Two of these are called “${named(twin)}”. Give one another name.` : clash ? `“${named(clash)}” is already the name of a page in this world. Pick another for ${clash.what.toLowerCase()}.` : ''
  const taken = () => new Set([...all.map((e) => nameKey(e.name)), ...rows.map((r) => nameKey(named(r)))])
  const surprise = (r: Row) => dealFreshName(surpriseFor(r.page.type, r.page.tags, kit?.names.find((n) => n.id === r.id)?.surprise), taken())
  const names = partyNames(party)
  const lateDate = !!date && date < today
  const apply = async () => {
    if (blocker || lateDate) return
    setBusy(true)
    setProblem('')
    try {
      const done = await applyKitNames(world.id, { names: rows.map((r) => ({ id: r.id, to: named(r) })), party: names, date })
      close(world.id)
      onClose()
      const bits = [
        done.renamed ? `Renamed ${done.renamed === 1 ? 'one name' : `${done.renamed} names`} on every page, link, scene and fight` : 'Kept the names it came with',
        done.added ? `added ${done.added === 1 ? names[0] : `${done.added} player characters`} to the party` : '',
        date ? `set #1 for ${new Date(`${date}T12:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}` : '',
      ].filter(Boolean)
      toast(`${bits.length > 1 ? `${bits.slice(0, -1).join(', ')} and ${bits.at(-1)}` : bits[0]}.`, done.undo)
    } catch (err) {
      console.warn('Make it yours failed', err)
      setProblem(ownWords(err) ? err.message : 'Couldn’t make the changes. Nothing was changed: try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Make it yours" onClose={onClose}>
      <form
        className="kit-card"
        onSubmit={(e) => {
          e.preventDefault()
          void apply()
        }}
      >
        <p className="muted">
          {world.name} is ready to run. Change any name and it changes on every page, link, scene and fight that uses it. <Help topic="kitCard" />
        </p>
        <div className="kit-surprise-all">
          <button
            type="button"
            className="small"
            onClick={() => {
              const next = { ...values }
              const used = new Set(all.map((e) => nameKey(e.name)))
              for (const r of rows) {
                const name = dealFreshName(surpriseFor(r.page.type, r.page.tags, kit?.names.find((n) => n.id === r.id)?.surprise), used)
                used.add(nameKey(name))
                next[r.id] = name
              }
              setValues(next)
            }}
          >
            <Ico as={Shuffle} /> Surprise me with all of them
          </button>
        </div>
        <ol className="kit-rows">
          {rows.map((r) => (
            <li key={r.id} className="kit-row">
              <label htmlFor={`kit-${r.id}`}>
                <b>{r.what}</b>
                {r.role && <span className="muted small">{r.role}</span>}
              </label>
              <div className="kit-name">
                <input
                  id={`kit-${r.id}`}
                  value={r.value}
                  placeholder={r.page.name}
                  maxLength={NAME_MOST}
                  autoComplete="off"
                  onChange={(e) => setValues({ ...values, [r.id]: e.target.value })}
                />
                <button type="button" className="kit-shuffle" onClick={() => setValues({ ...values, [r.id]: surprise(r) })} aria-label={`Surprise me: ${r.what}`} title="Surprise me">
                  <Ico as={Shuffle} />
                  <span className="kit-shuffle-words">Surprise me</span>
                </button>
              </div>
            </li>
          ))}
        </ol>
        <label className="kit-party">
          <span>
            <b>Your party</b> <span className="muted small">(you can do this later) One player character a line. They start visible to players, so each player can claim their own.</span>
          </span>
          <TextArea id="kit-party" value={party} onChange={(e) => setParty(e.target.value)} rows={3} placeholder={'Sera\nBrannoc\nPip'} box="kit-party" />
        </label>
        <label className="kit-date">
          <span>
            <b>When you play #1</b> <span className="muted small">(you can leave it empty)</span>
          </span>
          <input type="date" id="kit-date" min={today} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        {(blocker || lateDate || problem) && (
          <p className="error" role="alert">
            {blocker || (lateDate ? 'That day has gone by: pick today or a day to come, or leave it empty.' : problem)}
          </p>
        )}
        <div className="row wrap kit-actions">
          <button className="primary" disabled={busy || !!blocker || lateDate}>
            {changed.length ? 'Use these names' : 'Keep these names'}
          </button>
          <button type="button" onClick={onClose} disabled={busy}>
            Not now
          </button>
          <span className="muted small grow">Everything starts GM only, except the campaign and your party.</span>
        </div>
      </form>
    </Modal>
  )
}
