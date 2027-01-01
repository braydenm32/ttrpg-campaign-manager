import { useState, type ReactNode } from 'react'
import { DiceFive, HandPointing, X } from '@phosphor-icons/react'
import { readPool, writePool } from './actionRoll'
import { FIRST_POOL, PoolPicker } from './actionRollPicker'
import { rollExample } from './gameWords'
import { diceExample, naturalWord, quickDice, roll, rollName, typedRoll, type Roll } from './dice'
import { Said } from './said'
import { Ico } from './icons'
import { removeWithUndo } from './undo'

/**
 * The one dice roller: the same buttons, box and result for the GM at the Lectern and for players
 * on their phones. The quick buttons follow the game (Hope and Fear for Daggerheart, pools for
 * Vampire, d100 for Call of Cthulhu, Advantage for D&D, and Blades in the Dark's rolls with their
 * position and effect). "My rolls" keeps rolls you make again and
 * again as buttons. "Rolled real dice?" lets anyone type in what their own dice showed: it's marked
 * as typed in wherever it shows, so it's never taken for a roll the app made.
 */

/** A roll as a roller shows it. */
export interface ShownRoll {
  id: string
  /** Who rolled it, in a table's shared list. */
  who?: string
  expr: string
  total: number
  detail: string
  crit?: 'high' | 'low'
  outcome?: string
  typed?: boolean
  /** Sent to the GM alone (a player's "Just to my GM" roll). */
  secret?: boolean
}

/** A saved roll: a name and its dice ("Goblin attack", "d20+4"). */
export interface SavedRoll {
  id: string
  name: string
  expr: string
}

export interface MyRolls {
  list: SavedRoll[]
  save: (name: string, expr: string) => unknown
  forget: (r: SavedRoll) => unknown
  /** Puts a forgotten one back (for Undo). */
  restore: (r: SavedRoll) => unknown
}

export function DiceRoller({
  system,
  onRoll,
  log,
  big = true,
  mine,
  note,
  extra,
  logLimit = 8,
  className = '',
}: {
  /** The game being played, for the quick buttons. */
  system?: string
  /** Does something with a roll (keeps it, sends it). Gives back a message when it went wrong. */
  onRoll: (r: Roll) => void | string | Promise<void | string>
  /** The rolls to list, newest first. */
  log: ShownRoll[]
  /** Show the newest roll large, above the others. */
  big?: boolean
  mine?: MyRolls
  /** A line under the buttons: who sees these rolls. */
  note?: ReactNode
  /** Switches above the result ("Just to my GM"). */
  extra?: ReactNode
  logLimit?: number
  className?: string
}) {
  const [expr, setExpr] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async (make: () => Roll) => {
    let r: Roll
    try {
      r = make()
    } catch (err) {
      return setError((err as Error).message)
    }
    setError('')
    setBusy(true)
    try {
      const problem = await onRoll(r)
      if (problem) setError(problem)
    } finally {
      setBusy(false)
    }
  }
  // Blades in the Dark: the buttons are how many dice, rolled as the picker above them says.
  const [pool, setPool] = useState(FIRST_POOL)
  const quick = quickDice(system).map((d) => ({ ...d, pooled: !!readPool(d.expr) }))
  const exprOf = (d: { expr: string; pooled: boolean }) => (d.pooled ? writePool({ ...pool, dice: readPool(d.expr)?.dice }) : d.expr)
  const [first, ...rest] = log
  return (
    <div className={`dice-roller ${className}`}>
      {quick.some((d) => d.pooled) && <PoolPicker value={pool} onChange={setPool} />}
      <div className="row wrap dice-buttons">
        {quick.map((d) => (
          <button key={d.expr} title={d.title} disabled={busy} onClick={() => go(() => roll(exprOf(d)))}>
            {d.label}
          </button>
        ))}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          if (expr.trim()) void go(() => roll(expr))
        }}
      >
        <input value={expr} onChange={(e) => setExpr(e.target.value)} placeholder={`Or type dice, ${diceExample(system)}`} aria-label="Dice to roll" />
        <button className="primary" disabled={!expr.trim() || busy}>
          <Ico as={DiceFive} /> Roll
        </button>
      </form>
      {mine && <MyRollButtons system={system} mine={mine} busy={busy} onRoll={(r) => go(() => ({ ...roll(r.expr), expr: `${r.name}: ${r.expr}` }))} />}
      <TypeInRoll busy={busy} onAdd={(total, what) => go(() => typedRoll(total, what))} />
      {extra}
      {note && <p className="muted small dice-note">{note}</p>}
      {error && <p className="error small" role="alert">{error}</p>}
      {big && <SaidRoll r={first} />}
      {big && first && <RollResult r={first} />}
      {(big ? rest : log).length > 0 && <RollLog rolls={big ? rest : log} limit={logLimit} quiet={big} />}
    </div>
  )
}

/** "Rolled real dice?": type in the total your own dice showed. */
function TypeInRoll({ onAdd, busy }: { onAdd: (total: number, what: string) => unknown; busy: boolean }) {
  const [open, setOpen] = useState(false)
  const [total, setTotal] = useState('')
  const [what, setWhat] = useState('')
  const n = Number(total)
  const ok = total.trim() !== '' && Number.isFinite(n)
  if (!open)
    return (
      <button type="button" className="link small type-in-open" onClick={() => setOpen(true)}>
        <Ico as={HandPointing} /> Rolled real dice? Type in what they showed
      </button>
    )
  return (
    <form
      className="row wrap type-in"
      onSubmit={(e) => {
        e.preventDefault()
        if (!ok) return
        void onAdd(Math.round(n), what)
        setTotal('')
        setWhat('')
      }}
    >
      <input className="hp-input" inputMode="numeric" autoFocus value={total} onChange={(e) => setTotal(e.target.value)} placeholder="17" aria-label="What your dice showed (the total)" />
      <input value={what} onChange={(e) => setWhat(e.target.value)} placeholder="What for? (optional, e.g. Stealth)" aria-label="What the roll was for" />
      <button disabled={!ok || busy}>Add</button>
      <button type="button" className="ghost small" onClick={() => setOpen(false)} aria-label="Close">
        <Ico as={X} />
      </button>
    </form>
  )
}

/** "My rolls": saved rolls as buttons, with a small form to save another. */
function MyRollButtons({ system, mine, busy, onRoll }: { system?: string; mine: MyRolls; busy: boolean; onRoll: (r: SavedRoll) => unknown }) {
  const example = rollExample(system)
  const [name, setName] = useState('')
  const [expr, setExpr] = useState('')
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  return (
    <div className="my-rolls">
      <div className="row wrap">
        <span className="small muted">My rolls</span>
        {mine.list.map((r) => (
          <span key={r.id} className="saved-roll">
            <button className="small" title={r.expr} disabled={busy} onClick={() => onRoll(r)}>
              <Ico as={DiceFive} /> {r.name} <span className="muted small">{r.expr}</span>
            </button>
            {editing && (
              <button className="ghost small" aria-label={`Remove ${r.name}`} onClick={() => void removeWithUndo(`${r.name} removed.`, () => mine.forget(r), () => mine.restore(r))}>
                <Ico as={X} />
              </button>
            )}
          </span>
        ))}
        {!adding && (
          <button type="button" className="ghost small" onClick={() => setAdding(true)}>
            + Save a roll
          </button>
        )}
        {mine.list.length > 0 && (
          <button type="button" className="ghost small" onClick={() => setEditing(!editing)}>
            {editing ? 'Done' : 'Remove some'}
          </button>
        )}
      </div>
      {adding && (
        <form
          className="row wrap"
          onSubmit={(e) => {
            e.preventDefault()
            const dice = expr.trim()
            if (!dice) return
            try {
              roll(dice)
            } catch (err) {
              return setError((err as Error).message)
            }
            setError('')
            void mine.save(name.trim() || dice, dice)
            setName('')
            setExpr('')
            setAdding(false)
          }}
        >
          <input value={name} autoFocus onChange={(e) => setName(e.target.value)} placeholder={`Name, e.g. ${example.name}`} aria-label="Roll name" />
          <input className="hp-input wide-dice" value={expr} onChange={(e) => setExpr(e.target.value)} placeholder={example.dice} aria-label="Dice" />
          <button disabled={!expr.trim()}>Save</button>
          <button type="button" className="ghost small" onClick={() => setAdding(false)}>
            Cancel
          </button>
        </form>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
      {!mine.list.length && !adding && <p className="muted small my-rolls-hint">Save rolls you make again and again, like “{example.name} {example.dice}”. Each becomes a button.</p>}
    </div>
  )
}

/** The newest roll, said to a screen reader as it lands. */
export function SaidRoll({ r }: { r?: ShownRoll }) {
  return <Said at={r?.id ?? ''} text={r ? `${rollName(r.expr)}: ${r.total}${r.outcome || naturalWord(r) ? `, ${r.outcome || naturalWord(r)}` : ''}` : ''} />
}

/** The newest roll, large: its total, what it means, and how it came out. */
export function RollResult({ r }: { r: ShownRoll }) {
  return (
    <div className={`roll-result ${r.crit ?? ''}`}>
      <span className="roll-total">{r.total}</span>
      <span className="small">
        {(r.outcome || naturalWord(r)) && <b className="roll-outcome">{r.outcome || naturalWord(r)} </b>}
        {r.who && <span>{r.who} </span>}
        <span className="muted">
          {r.typed ? <>{rollName(r.expr)}: <TypedTag /></> : <RollHow expr={r.expr} detail={stripOutcome(r.detail, r.outcome)} />}
        </span>
        {r.secret && <span className="tag">just to you</span>}
      </span>
    </div>
  )
}

/** The mark on a roll typed in from real dice. */
export function TypedTag() {
  return (
    <span className="tag typed-tag" title="Typed in from real dice, not rolled by the app">
      <Ico as={HandPointing} /> typed in
    </span>
  )
}

/** The detail without the outcome words at its end (they're shown on their own). */
const stripOutcome = (detail: string, outcome?: string) => (outcome && detail.endsWith(` · ${outcome}`) ? detail.slice(0, -(outcome.length + 3)) : detail)

/** Rolls, newest first: the total, who, what was rolled and how it came out. */
export function RollLog({ rolls, limit = 8, quiet }: { rolls: ShownRoll[]; limit?: number; /** The newest roll is said on its own (SaidRoll): a line moving down into this list isn't news. */ quiet?: boolean }) {
  return (
    <ul className="roll-log table-rolls" aria-live={quiet ? undefined : 'polite'}>
      {rolls.slice(0, limit).map((r) => (
        <li key={r.id} className={r.crit ?? ''}>
          <b className="roll-total-small">{r.total}</b> {r.who && <span>{r.who}</span>} {(r.outcome || naturalWord(r)) && <b className="small roll-outcome">{r.outcome || naturalWord(r)}</b>}{' '}
          <span className="muted small">
            {r.typed ? <>{rollName(r.expr)}: <TypedTag /></> : <RollHow expr={r.expr} detail={stripOutcome(r.detail, r.outcome)} />}
          </span>
          {r.secret && <span className="tag small">just to you</span>}
        </li>
      ))}
    </ul>
  )
}

/** What was rolled and how each die came out. A roll whose dice already say what it was ("d20 [14]") isn't named twice. */
export function RollHow({ expr, detail }: { expr: string; detail: string }) {
  const plain = (x: string) => x.replace(/\s*\[[^\]]*\]/g, '').replace(/\s·\s.*$/, '').replace(/\s+/g, '').toLowerCase()
  const what = rollName(expr)
  const said = plain(detail)
  // “Stealth: d20+7” keeps the name and drops the dice after it.
  const name = !said ? what : plain(what) === said ? '' : what.toLowerCase().replace(/\s+/g, '').endsWith(`:${said}`) ? what.slice(0, what.lastIndexOf(':')) : what
  return (
    <>
      {name && `${name}: `}
      <RollDetail text={detail} />
    </>
  )
}

/** Shows dropped dice (from "keep highest/lowest") struck through. */
export function RollDetail({ text }: { text: string }) {
  return (
    <>
      {text.split(/~~(\d+)~~/).map((part, i) => (i % 2 ? <s key={i}>{part}</s> : <span key={i}>{part}</span>))}
    </>
  )
}

/** A player's saved rolls, kept on this device for this world. */
export function useDeviceRolls(worldId: string): MyRolls {
  const key = `myRolls.${worldId}`
  const read = (): SavedRoll[] => {
    try {
      const v: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
      return Array.isArray(v) ? v.filter((x): x is SavedRoll => !!x && typeof x.id === 'string' && typeof x.name === 'string' && typeof x.expr === 'string').slice(0, 40) : []
    } catch {
      return []
    }
  }
  const [list, setList] = useState(read)
  const write = (next: SavedRoll[]) => {
    setList(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      // Kept until the page closes.
    }
  }
  return {
    list,
    save: (name, expr) => write([...read(), { id: crypto.randomUUID(), name, expr }]),
    forget: (r) => write(read().filter((x) => x.id !== r.id)),
    restore: (r) => write(read().some((x) => x.id === r.id) ? read() : [...read(), r]),
  }
}
