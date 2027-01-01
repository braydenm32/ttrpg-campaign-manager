import { EFFECTS, POSITIONS, type Pool } from './actionRoll'
import { Help } from './help'

/**
 * What kind of roll in Blades in the Dark, and for an action roll the position and the effect the GM has
 * set: three small rows of choices over the dice buttons (src/diceRoller.tsx, the GM's and the players')
 * and in the Lectern's call for a roll. Risky and standard to start with, as the game says.
 */

export type PoolKind = Pick<Pool, 'kind' | 'position' | 'effect'>
export const FIRST_POOL: PoolKind = { kind: 'action', position: 'risky', effect: 'standard' }

const KINDS: [Pool['kind'], string][] = [
  ['action', 'Action'],
  ['resist', 'Resistance'],
  ['fortune', 'Fortune'],
]
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function Choice<T extends string>({ name, of, value, onPick }: { name: string; of: [T, string][]; value: T | undefined; onPick: (v: T) => void }) {
  return (
    <div className="row wrap small">
      <span className="muted pool-choice">{name}</span>
      <div className="segmented" role="group" aria-label={name}>
        {of.map(([v, label]) => (
          <button key={v} type="button" className={value === v ? 'on' : ''} aria-pressed={value === v} onClick={() => onPick(v)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function PoolPicker({ value, onChange, help = true }: { value: PoolKind; onChange: (p: PoolKind) => void; help?: boolean }) {
  return (
    <div className="pool-picker">
      <div className="row">
        <Choice name="Roll" of={KINDS} value={value.kind} onPick={(kind) => onChange({ ...value, kind })} />
        {help && <Help topic="actionRoll" keep />}
      </div>
      {value.kind === 'action' && (
        <>
          <Choice name="Position" of={POSITIONS.map((p) => [p, capital(p)])} value={value.position} onPick={(position) => onChange({ ...value, position })} />
          <Choice name="Effect" of={EFFECTS.map((e) => [e, capital(e)])} value={value.effect} onPick={(effect) => onChange({ ...value, effect })} />
        </>
      )}
    </div>
  )
}
