import { useId, useState } from 'react'
import { Minus, Plus, X } from '@phosphor-icons/react'
import type { Combatant } from './db'
import { conditionWords, countsDown, numberedCondition, setCounts, type CountRules } from './conditions'
import { Help } from './help'
import { Ico } from './icons'
import { removeWithUndo } from './undo'

/**
 * A combatant's conditions in the fight's list. One with a number says which kind it is: turns left
 * (“Burning · 2 rounds”) or a level that stays (“Exhausted 2”); a tap on it, with the combatant open,
 * changes the number or which of the two it is (src/conditions.ts).
 */

const says = (k: string, rules?: CountRules) => (!numberedCondition(k) ? undefined : countsDown(k, rules) ? 'Goes down by one at the end of their turn' : 'A level: stays until you change it')

/** On the closed line: words only. */
export const ConditionTag = ({ k, rules }: { k: string; rules?: CountRules }) => (
  <span className="tag" title={says(k, rules)}>
    {conditionWords(k, rules)}
  </span>
)

export function ConditionChips({ c, rules, change, worldId }: { c: Combatant; rules?: CountRules; change: (id: string, fn: (c: Combatant) => void) => unknown; worldId?: string }) {
  // The condition whose number is being looked at, by its name, so it stays open as the number changes.
  const [open, setOpen] = useState<string>()
  const chosen = open === undefined ? undefined : c.conditions.find((k) => numberedCondition(k)?.name === open)
  const boxId = useId()
  const take = (k: string) =>
    removeWithUndo(
      `${k} taken off ${c.name}.`,
      () => change(c.id, (x) => void (x.conditions = x.conditions.filter((y) => y !== k))),
      () => change(c.id, (x) => void (x.conditions = [...new Set([...x.conditions, k])])),
    )
  return (
    <>
      <span className="tags">
        {c.conditions.map((k) => {
          const num = numberedCondition(k)
          return (
            <span key={k} className="tag">
              {num ? (
                <button type="button" className="condition-number" title={says(k, rules)} aria-expanded={num.name === open} aria-controls={num.name === open ? boxId : undefined} onClick={() => setOpen(num.name === open ? undefined : num.name)}>
                  {conditionWords(k, rules)}
                </button>
              ) : (
                k
              )}
              <button type="button" title="Remove" aria-label={`Remove ${k}`} onClick={() => take(k)}>
                <Ico as={X} />
              </button>
            </span>
          )
        })}
      </span>
      {chosen && <NumberBox key={open} id={boxId} k={chosen} c={c} rules={rules} change={change} worldId={worldId} take={() => take(chosen)} />}
    </>
  )
}

/** Its number up or down, and whether it goes down by itself. */
function NumberBox({ id, k, c, rules, change, worldId, take }: { id: string; k: string; c: Combatant; rules?: CountRules; change: (id: string, fn: (c: Combatant) => void) => unknown; worldId?: string; take: () => void }) {
  const { name, n } = numberedCondition(k)!
  // From what is saved: two quick presses are two.
  const step = (by: number) =>
    change(c.id, (x) => {
      const at = x.conditions.findIndex((y) => numberedCondition(y)?.name === name)
      const now = at < 0 ? undefined : numberedCondition(x.conditions[at])
      if (now) x.conditions = [...new Set(x.conditions.map((y, i) => (i === at ? `${name} ${Math.min(10, Math.max(1, now.n + by))}` : y)))]
    })
  return (
    <span className="condition-box row wrap" id={id} role="group" aria-label={`${name} on ${c.name}`}>
      <strong>{name}</strong>
      <button type="button" className="small" aria-label={n > 1 ? `${name} down to ${n - 1}` : `Take ${name} off`} onClick={() => (n > 1 ? step(-1) : take())}>
        <Ico as={Minus} />
      </button>
      <span aria-live="polite">{n}</span>
      <button type="button" className="small" aria-label={`${name} up to ${n + 1}`} disabled={n >= 10} onClick={() => step(1)}>
        <Ico as={Plus} />
      </button>
      {worldId && (
        <select className="condition-select" aria-label={`What the number on ${name} means`} value={countsDown(k, rules) ? 'down' : 'stays'} onChange={(e) => void setCounts(worldId, name, e.target.value === 'down', rules?.system)}>
          <option value="down">Goes down each turn</option>
          <option value="stays">Stays until you change it</option>
        </select>
      )}
      <Help topic="conditionNumber" />
    </span>
  )
}
