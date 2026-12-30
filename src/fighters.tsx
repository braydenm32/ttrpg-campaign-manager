import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { DraftText } from './components'
import { Ico } from './icons'
import { rollDie } from './dice'
import { removeWithUndo, toast, toastShowing } from './undo'
import { keepHpRun, lastHpRun, type HpRun } from './lecternFight'
import { Shield, DiceFive, Skull, CaretDown, DeviceMobile, EyeSlash, HandPointing, Flashlight } from '@phosphor-icons/react'
import type { Combatant, LecternState } from './db'
import { marksFor } from './sheetSetup'
import { initiativeOrder } from './encounters'
import { foesWinTies } from './initiativeRules'

/**
 * One fighter in the Lectern's Initiative list: a single line (name, initiative, HP bar, quick
 * -5 / -1 / +1) with everything else a tap away, plus the pieces that run a fight: conditions
 * that count down, and the "Down" list for fighters who are out.
 */

export { CONDITIONS } from './encounters'

export const toNumber = (v: string) => {
  const n = parseInt(v, 10)
  return Number.isNaN(n) ? null : n
}

/**
 * A condition ending in a small number, like “Burning 2”, counts that many turns: it goes down by
 * one at the end of the fighter's turn and comes off at 0. Notes like “ends round 5” are left alone.
 */
const COUNTING = /^(.*\S)\s+(\d{1,2})$/
export const countsDown = (k: string) => {
  const m = k.match(COUNTING)
  return !!m && Number(m[2]) <= 10 && Number(m[2]) > 0 && !/\b(round|rounds|ends?|until|dc|level)\b/i.test(m[1])
}

/** Ticks a fighter's counting conditions down by one. Returns the ones that just ran out. */
/** A condition as a chip says it: “Burning 2” is “Burning · 2 rounds”, so the number reads as rounds left. */
export function conditionWords(k: string) {
  const m = countsDown(k) ? k.match(COUNTING) : null
  return m ? `${m[1]} · ${m[2]} round${m[2] === '1' ? '' : 's'}` : k
}

export function tickConditions(c: Combatant) {
  const ended: string[] = []
  c.conditions = c.conditions.flatMap((k) => {
    if (!countsDown(k)) return [k]
    const m = k.match(COUNTING)!
    const left = Number(m[2]) - 1
    if (left <= 0) {
      ended.push(m[1])
      return []
    }
    return [`${m[1]} ${left}`]
  })
  return ended
}

/**
 * Damage (n > 0) or healing (n < 0... use heal) on one fighter: damage takes temporary hit points
 * first, then hit points, never below 0; healing never goes past the most (when it's known) and
 * never adds temporary hit points.
 */
/** A detail's name made short for the fighter's line: "Passive Perception" is "PP", "Evasion" stays. */
const short = (name: string) => (name.length > 12 && name.includes(' ') ? name.split(/\s+/).map((w) => w[0]?.toUpperCase()).join('') : name)

export function hurt(x: Combatant, n: number) {
  const temp = Math.min(x.tempHp ?? 0, n)
  if (temp > 0) x.tempHp = (x.tempHp ?? 0) - temp || undefined
  const now = (x.hp ?? x.maxHp ?? 0) - (n - temp)
  x.hp = Math.max(0, now)
}
export function heal(x: Combatant, n: number) {
  const was = x.hp ?? x.maxHp ?? 0
  const now = was + n
  // Healing never lowers HP, even above the maximum (temporary boosts, a sheet's own number): PLAY-9.
  x.hp = Math.max(0, was, x.maxHp ? Math.min(now, x.maxHp) : now)
}

export function HpControl({
  c,
  onChange,
  thresholds,
}: {
  c: Combatant
  onChange: (fn: (c: Combatant) => void) => void
  /** Daggerheart: damage is turned into hit points to mark (1, 2 or 3) by the page's thresholds. */
  thresholds?: { major: number; severe: number }
}) {
  const [amount, setAmount] = useState('')
  // What HP was before the last change, so a slip can be taken back.
  const [was, setWas] = useState<number | null>(null)
  // "+8" heals and "-8" damages whatever button or key is used; a bare number follows the button (Enter damages).
  // ½ and ×2 damage half or double what's typed (resisted, or a weakness), rounded down.
  const apply = (button: 1 | -1, times = 1) => {
    const m = amount.trim().match(/^([+\-−–])?\s*(\d+)/)
    if (!m) return
    const sign = m[1] && times === 1 ? (m[1] === '+' ? 1 : -1) : button
    const typed = Math.floor(Number(m[2]) * times)
    const n = thresholds && sign < 0 ? marksFor(typed, thresholds) : typed
    setWas(c.hp ?? c.maxHp ?? 0)
    onChange((x) => (sign < 0 ? hurt(x, n) : heal(x, n)))
    setAmount('')
  }
  if (c.hp == null && c.maxHp == null)
    return (
      <button className="ghost small" onClick={() => onChange((x) => void ((x.hp = 10), (x.maxHp = 10)))}>
        + track HP
      </button>
    )
  const pct = c.maxHp ? Math.max(0, Math.min(1, (c.hp ?? 0) / c.maxHp)) : 1
  return (
    <span className="hp">
      <span className="hp-bar" title={`${c.hp} / ${c.maxHp ?? '?'}`}>
        <span style={{ width: `${pct * 100}%` }} className={pct <= 0.25 ? 'low' : pct <= 0.5 ? 'mid' : ''} />
      </span>
      <DraftText className="hp-input" inputMode="numeric" value={c.hp?.toString() ?? ''} title="Current HP" aria-label={`Current HP of ${c.name}`} onCommit={(v) => onChange((x) => void (x.hp = toNumber(v)))} />
      <span className="muted">/</span>
      <DraftText className="hp-input" inputMode="numeric" value={c.maxHp?.toString() ?? ''} title="Max HP" aria-label={`Most HP of ${c.name}`} onCommit={(v) => onChange((x) => void (x.maxHp = toNumber(v)))} />
      <input
        className="hp-input"
        value={amount}
        placeholder="±"
        aria-label={`Damage or healing for ${c.name}`}
        title="Amount of damage or healing. Type +5 to heal or −5 to damage; a plain number follows the button you press (Enter damages)."
        onChange={(e) => setAmount(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && apply(-1)}
      />
      <button className="ghost" title="Damage" aria-label={`Damage ${c.name}`} onClick={() => apply(-1)}>
        −
      </button>
      <button className="ghost" title="Heal" aria-label={`Heal ${c.name}`} onClick={() => apply(1)}>
        +
      </button>
      <button className="ghost small" title="Half damage (resisted), rounded down" aria-label={`Half damage to ${c.name}`} onClick={() => apply(-1, 0.5)}>
        ½
      </button>
      <button className="ghost small" title="Double damage (a weakness, or a critical)" aria-label={`Double damage to ${c.name}`} onClick={() => apply(-1, 2)}>
        ×2
      </button>
      {thresholds && (
        <span className="small muted marks-hint" title="Daggerheart: under Major marks 1 HP, Major or more marks 2, Severe or more marks 3">
          {/^\d+$/.test(amount.trim()) ? `${amount.trim()} damage marks ${marksFor(Number(amount.trim()), thresholds)} HP` : `Major ${thresholds.major}, Severe ${thresholds.severe}`}
        </span>
      )}
      <label className="row small muted temp-hp" title="Temporary hit points: damage takes these first">
        Temp
        <DraftText className="hp-input" inputMode="numeric" value={c.tempHp ? String(c.tempHp) : ''} placeholder="0" aria-label={`Temporary HP of ${c.name}`} onCommit={(v) => onChange((x) => void (x.tempHp = toNumber(v) || undefined))} />
      </label>
      {was !== null && (
        <button
          className="ghost small"
          title="Put HP back to what it was before the last change"
          onClick={() => {
            onChange((x) => void (x.hp = was))
            setWas(null)
          }}
        >
          Undo (was {was})
        </button>
      )}
    </span>
  )
}

/** Adds a condition: the usual ones in a list, and “Something else…” opens a box right here (no pop-up). */
function ConditionPicker({ c, options, onAdd }: { c: Combatant; options: string[]; onAdd: (k: string) => void }) {
  const [custom, setCustom] = useState<string>()
  if (custom !== undefined)
    return (
      <form
        className="row condition-custom"
        onSubmit={(e) => {
          e.preventDefault()
          const v = custom.trim()
          if (v) onAdd(v)
          setCustom(undefined)
        }}
      >
        <input
          autoFocus
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setCustom(undefined)}
          placeholder="e.g. Burning 2 or Marked"
          aria-label={`Condition for ${c.name}`}
          title="A number at the end counts down each turn, like “Burning 2”."
        />
        <button className="small" disabled={!custom.trim()}>
          Add
        </button>
        <button type="button" className="ghost small" onClick={() => setCustom(undefined)}>
          Cancel
        </button>
      </form>
    )
  return (
    <select
      className="condition-select"
      value=""
      aria-label={`Add a condition to ${c.name}`}
      onChange={(e) => {
        if (e.target.value === '__custom') setCustom('')
        else if (e.target.value) onAdd(e.target.value)
      }}
    >
      <option value="">+ condition</option>
      {options.filter((k) => !c.conditions.includes(k)).map((k) => (
        <option key={k}>{k}</option>
      ))}
      <option value="__custom">Something else…</option>
    </select>
  )
}

type Change = (id: string, fn: (c: Combatant) => void) => unknown
type EditL = (fn: (l: LecternState) => void) => unknown

/** The turn and round before a fighter left the order, so Undo can give the turn back. */
export interface TurnBefore {
  activeId?: string
  round: number
  /** Whose turn it was just after. */
  after?: string
}

/** Takes a fighter out of the order (removed, or just marked down), passing the turn on if it was theirs. */
export function removeFighter(l: LecternState, id: string, mode: 'remove' | 'down'): TurnBefore {
  const before: TurnBefore = { activeId: l.combat.activeId, round: l.combat.round }
  const live = initiativeOrder(l.combat.combatants, foesWinTies(l.combat)).filter((x) => !x.defeated)
  if (l.combat.activeId === id) {
    const i = live.findIndex((x) => x.id === id)
    const rest = live.filter((x) => x.id !== id)
    if (rest.length && i === live.length - 1) l.combat.round++
    l.combat.activeId = rest.length ? rest[i % rest.length].id : undefined
  }
  if (mode === 'remove') l.combat.combatants = l.combat.combatants.filter((x) => x.id !== id)
  else {
    const c = l.combat.combatants.find((x) => x.id === id)
    if (c) c.defeated = true
  }
  before.after = l.combat.activeId
  return before
}

/**
 * Undo for a fighter taken out on their own turn: the turn (and the round, if it had moved on) goes
 * back to them, unless the fight has moved on since (PLAY-5).
 */
export function giveTurnBack(l: LecternState, id: string, before: TurnBefore | undefined) {
  if (!before || before.activeId !== id || l.combat.activeId !== before.after) return
  l.combat.activeId = id
  l.combat.round = before.round
}

/** Tab, Shift+Tab and Enter in a row's initiative box go to the next (or the one before) down the list. */
function initBoxKeys(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key !== 'Tab' && e.key !== 'Enter') return
  const boxes = [...(e.currentTarget.closest('ol')?.querySelectorAll<HTMLInputElement>('input.init-box') ?? [])]
  const at = boxes.indexOf(e.currentTarget)
  const to = boxes[at + (e.shiftKey ? -1 : 1)]
  if (!to) {
    if (e.key === 'Enter') e.currentTarget.blur()
    return
  }
  e.preventDefault()
  to.focus()
  to.select()
}

export function Fighter({
  c,
  active,
  open,
  onToggle,
  change,
  edit,
  initMod,
  initDie = 20,
  numbered = true,
  onSpotlight,
  statBlock,
  conditionOptions,
  pick,
  line,
  thresholds,
  heldDown,
  unseen,
  shownAnyway,
}: {
  c: Combatant
  active: boolean
  open: boolean
  onToggle: () => void
  change: Change
  edit: EditL
  initMod: number
  /** The fight's initiative die (d20, Cyberpunk's d10); 0 = no roll (Call of Cthulhu orders by DEX). */
  initDie?: number
  /** Whether this fight's turn order goes by numbers at all (Daggerheart's spotlight and free order don't). */
  numbered?: boolean
  /** Spotlight and free order: hand them the turn now. */
  onSpotlight?: () => void
  /** Their page's stat block, a tap away (see src/statBlocks.tsx). */
  statBlock?: ReactNode
  conditionOptions: string[]
  /** "Hit several": a tick on the line, to hit everyone ticked at once. */
  pick?: { on: boolean; toggle: () => void }
  /** Details from their page's sheet ticked "Initiative line" (Passive Perception 13, Hope 2 / 6). */
  line?: { name: string; value: string }[]
  /** Daggerheart damage thresholds from their page (see HpControl). */
  thresholds?: { major: number; severe: number }
  /** A foe just brought down, kept in its row for now (src/lecternFight.ts): marked Down, its quick buttons off. */
  heldDown?: boolean
  /**
   * Left out of the turn order players get, because players can't see its token (fightForPlayers in
   * src/mapTokens.ts): where that token is and why, in words (unseenWords). The row says so, so the GM
   * knows; the words themselves are in the line under the list too, where a tablet can read them.
   */
  unseen?: string
  /** Players can't see its token, and the GM ticked "Show in players' order anyway" (Combatant.anyway): where that token is and why, in the same words. */
  shownAnyway?: string
}) {
  const tracked = c.hp != null || c.maxHp != null
  const pct = c.maxHp ? Math.max(0, Math.min(1, (c.hp ?? 0) / c.maxHp)) : 1
  /**
   * Changes HP. A foe brought down to 0 leaves the turn order for the Down list at once, with Undo;
   * a player character or ally at 0 keeps their turn (they're down, not out: death saves, a healer).
   */
  const changeHp = async (fn: (x: Combatant) => void, quick = false) => {
    let was: { hp: Combatant['hp']; activeId?: string; round: number } | undefined
    let start: { hp: Combatant['hp']; tempHp?: number } | undefined
    let now: Combatant['hp']
    await edit((l) => {
      const x = l.combat.combatants.find((y) => y.id === c.id)
      if (!x) return
      const before = { hp: x.hp, activeId: l.combat.activeId, round: l.combat.round }
      start = { hp: x.hp, tempHp: x.tempHp }
      fn(x)
      now = x.hp
      if (x.side === 'foe' && x.hp === 0 && before.hp !== 0 && !x.defeated) {
        was = before
        removeFighter(l, x.id, 'down')
      }
    })
    if (!start || (!was && !quick)) return
    // −5, −1 and +1 pressed again and again on one fighter are one change: Undo goes back to before the first (SESSION-9).
    const last = lastHpRun()
    const run: HpRun = quick && last?.id === c.id && toastShowing(last.toast) ? last : { id: c.id, hp: start.hp, tempHp: start.tempHp, toast: 0 }
    const down = was ?? run.down
    const back = { hp: quick ? run.hp : start.hp, tempHp: quick ? run.tempHp : start.tempHp }
    const undo = () =>
      edit((l) => {
        const x = l.combat.combatants.find((y) => y.id === c.id)
        if (!x) return
        x.hp = back.hp
        if (quick) x.tempHp = back.tempHp
        if (!down) return
        x.defeated = false
        // It was their turn: it comes back to them.
        if (down.activeId === c.id) {
          l.combat.activeId = down.activeId
          l.combat.round = down.round
        }
      })
    const id = toast(was ? `${c.name} is at 0 HP and down.` : `${c.name}: ${back.hp ?? '?'} → ${now ?? '?'} HP.`, undo)
    keepHpRun(quick ? { ...run, toast: id, down } : undefined)
  }
  const nudge = (d: number) => changeHp((x) => (d < 0 ? hurt(x, -d) : heal(x, d)), true)
  return (
    <li className={`combatant side-${c.side} ${active ? 'active' : ''} ${c.hp === 0 || heldDown ? 'down' : ''} ${heldDown ? 'held-down' : ''}`} aria-current={active ? 'true' : undefined}>
      <div className="fighter-line">
        {/* On a laptop the initiative is a box at the start of the row, typed straight into, Tab to the next (SESSION-6). */}
        {numbered && (
          <DraftText
            className="init-input init-box"
            inputMode="numeric"
            value={c.init?.toString() ?? ''}
            placeholder="–"
            title="Initiative: type it here, Tab for the next one"
            aria-label={`Initiative of ${c.name}`}
            onKeyDown={initBoxKeys}
            onCommit={(v) =>
              change(c.id, (x) => {
                x.init = toNumber(v)
                x.initFrom = undefined
              })
            }
          />
        )}
        {pick && (
          <label className="fighter-pick" title={`Tick to hit ${c.name} with the others`}>
            <input type="checkbox" checked={pick.on} onChange={pick.toggle} aria-label={`Hit ${c.name} too`} />
          </label>
        )}
        <button className="fighter-name" aria-expanded={open} onClick={onToggle} title={open ? 'Hide the details' : 'Show the details: initiative, side, conditions…'}>
          {numbered && <span className="init-chip" title={c.initFrom === 'phone' ? 'Initiative, rolled on their phone' : c.initFrom === 'real' ? 'Initiative, from real dice typed in' : 'Initiative'}>
            {c.init ?? '–'}
            {c.initFrom && <Ico as={c.initFrom === 'phone' ? DeviceMobile : HandPointing} />}
          </span>}
          <strong className="combatant-name">{c.name}</strong>
          {heldDown && <span className="tag held-down-tag">Down</span>}
          {unseen !== undefined && (
            <span className="tag unseen-tag" title={`Left out of the turn order players get: ${unseen}.`}>
              <Ico as={EyeSlash} /> <span>Players don’t see</span>
            </span>
          )}
          <Ico as={CaretDown} />
        </button>
        {onSpotlight && !active && (
          <button className="ghost small spotlight-button" title={`Give ${c.name} the spotlight: it’s their turn now`} onClick={onSpotlight}>
            <Ico as={Flashlight} /> Their turn
          </button>
        )}
        {c.ac && (
          <span className="field-chip" title="Armour class / defence">
            <Ico as={Shield} /> <span className="sr-only">Armour </span>{c.ac}
          </span>
        )}
        {line?.map((x) => (
          <span key={x.name} className="field-chip sheet-chip" title={`${x.name}: ${x.value}`}>
            {short(x.name)} {x.value}
          </span>
        ))}
        {tracked && (
          <>
            <span className="hp-compact" title={`${c.hp ?? '?'} / ${c.maxHp ?? '?'} hit points`}>
              <span className="hp-bar">
                <span style={{ width: `${pct * 100}%` }} className={pct <= 0.25 ? 'low' : pct <= 0.5 ? 'mid' : ''} />
              </span>
              <span className="small">
                <span className="sr-only">Hit points </span>
                {c.hp ?? '?'}
                {c.maxHp != null && <span className="muted">/{c.maxHp}</span>}
                {!!c.tempHp && <span className="temp-chip" title={`${c.tempHp} temporary hit points`}> +{c.tempHp}</span>}
              </span>
            </span>
            <span className="hp-quick">
              {[-5, -1, 1].map((d) => (
                <button key={d} className="ghost small" aria-label={`${d < 0 ? 'Damage' : 'Heal'} ${c.name} by ${Math.abs(d)}`} disabled={heldDown} onClick={() => nudge(d)}>
                  {d > 0 ? `+${d}` : `−${-d}`}
                </button>
              ))}
            </span>
          </>
        )}
      </div>
      {/* The way round the safe rule (the owner's 1.2): a foe the table knows, whose token players can't see. */}
      {(unseen !== undefined || shownAnyway !== undefined) && (
        <label className="inline-check small anyway-tick" title={`${(unseen ?? shownAnyway)!.replace(/^./, (x) => x.toUpperCase())}.`}>
          <input
            type="checkbox"
            checked={shownAnyway !== undefined}
            onChange={(e) => {
              const on = e.target.checked
              change(c.id, (x) => {
                if (on) x.anyway = true
                else delete x.anyway
              })
            }}
            aria-label={`Show ${c.name} in players’ order anyway`}
          />{' '}
          Show in players’ order anyway
        </label>
      )}
      {c.conditions.length > 0 && !open && (
        <div className="tags fighter-conds small">
          {c.conditions.map((k) => (
            <span key={k} className="tag" title={countsDown(k) ? 'Counts down at the end of their turn' : undefined}>
              {conditionWords(k)}
            </span>
          ))}
        </div>
      )}
      {open && (
        <div className="fighter-details">
          {c.ac && (
            <span className="small muted">
              <Ico as={Shield} /> Armour class {c.ac}
            </span>
          )}
          <div className="row wrap">
            {numbered && <label className="row small muted init-in-details">
              Initiative
              <DraftText
                className="init-input"
                inputMode="numeric"
                value={c.init?.toString() ?? ''}
                placeholder="–"
                title="Initiative"
                saveOn="leave"
                onCommit={(v) =>
                  change(c.id, (x) => {
                    x.init = toNumber(v)
                    x.initFrom = undefined
                  })
                }
              />
            </label>}
            {numbered && initDie > 0 && <button
              className="ghost"
              title={`Roll d${initDie}${initMod ? ` ${initMod > 0 ? '+' : ''}${initMod}` : ''}`}
              aria-label={`Roll initiative for ${c.name}`}
              onClick={() =>
                change(c.id, (x) => {
                  x.init = rollDie(initDie) + initMod
                  x.initFrom = undefined
                })
              }
            >
              <Ico as={DiceFive} />
            </button>}
            <select
              className="side-select"
              value={c.side}
              title="Side"
              aria-label={`Side of ${c.name}`}
              onChange={(e) => {
                const v = e.target.value as Combatant['side']
                change(c.id, (x) => void (x.side = v))
              }}
            >
              <option value="pc">PC</option>
              <option value="ally">Ally</option>
              <option value="foe">Foe</option>
            </select>
            <span className="fighter-actions">
            <button
              className="small"
              title="Out of the fight: moves to the Down list below, and the turn passes on"
              onClick={() =>
{
                let before: TurnBefore | undefined
                void removeWithUndo(
                  `${c.name} is down.`,
                  () => edit((l) => void (before = removeFighter(l, c.id, 'down'))),
                  () =>
                    edit((l) => {
                      const x = l.combat.combatants.find((y) => y.id === c.id)
                      if (x) x.defeated = false
                      giveTurnBack(l, c.id, before)
                    }),
                )
              }}
            >
              <Ico as={Skull} /> Defeated
            </button>
            <button
              className="ghost"
              title="Remove"
              aria-label={`Remove ${c.name}`}
              onClick={() =>
{
                let before: TurnBefore | undefined
                void removeWithUndo(
                  `${c.name} is out of the fight.`,
                  () => edit((l) => void (before = removeFighter(l, c.id, 'remove'))),
                  () =>
                    edit((l) => {
                      if (!l.combat.combatants.some((x) => x.id === c.id)) l.combat.combatants.push(c)
                      giveTurnBack(l, c.id, before)
                    }),
                )
              }}
            >
              ✕
            </button>
            </span>
          </div>
          <div className="row wrap">
            <HpControl c={c} thresholds={thresholds} onChange={(fn) => void changeHp(fn)} />
          </div>
          {statBlock}
          <div className="row wrap">
            <span className="tags">
              {c.conditions.map((k) => (
                <span key={k} className="tag" title={countsDown(k) ? 'Counts down at the end of their turn' : undefined}>
                  {conditionWords(k)}
                  <button
                    title="Remove"
                    aria-label={`Remove ${k}`}
                    onClick={() =>
                      removeWithUndo(
                        `${k} taken off ${c.name}.`,
                        () => change(c.id, (x) => void (x.conditions = x.conditions.filter((y) => y !== k))),
                        () => change(c.id, (x) => void (x.conditions = [...new Set([...x.conditions, k])])),
                      )
                    }
                  >
                    ✕
                  </button>
                </span>
              ))}
            </span>
            <ConditionPicker c={c} options={conditionOptions} onAdd={(v) => change(c.id, (x) => void (x.conditions = [...new Set([...x.conditions, v])]))} />
          </div>
        </div>
      )}
    </li>
  )
}

/**
 * "Hit several": one number for everyone ticked (an area spell, a trap), as damage, half damage or
 * healing. Foes brought to 0 go Down, as with one at a time. One Undo puts them all back.
 */
export async function hitSeveral(edit: EditL, ids: string[], n: number, how: 'damage' | 'half' | 'heal', thresholdsOf?: (id: string) => { major: number; severe: number } | undefined) {
  let before: { cs: Combatant[]; activeId?: string; round: number } | undefined
  const names: string[] = []
  const untracked: string[] = []
  await edit((l) => {
    before = { cs: structuredClone(l.combat.combatants), activeId: l.combat.activeId, round: l.combat.round }
    names.length = 0
    untracked.length = 0
    for (const id of ids) {
      const x = l.combat.combatants.find((y) => y.id === id)
      if (!x) continue
      // No hit points kept here (the GM keeps them on paper): left alone, never counted as down.
      if (x.hp == null && x.maxHp == null) {
        untracked.push(x.name)
        continue
      }
      names.push(x.name)
      const was = x.hp
      if (how === 'heal') heal(x, n)
      else {
        const dmg = how === 'half' ? Math.floor(n / 2) : n
        const t = thresholdsOf?.(x.id)
        hurt(x, t ? marksFor(dmg, t) : dmg)
      }
      if (x.side === 'foe' && x.hp === 0 && was !== 0 && !x.defeated) removeFighter(l, x.id, 'down')
    }
  })
  const skipped = untracked.length ? ` ${untracked.join(', ')} ${untracked.length > 1 ? 'have' : 'has'} no hit points here, so ${untracked.length > 1 ? 'they were' : 'it was'} left as ${untracked.length > 1 ? 'they are' : 'it is'}.` : ''
  if (!before || !names.length) return untracked.length ? void toast(skipped.trim()) : undefined
  const back = before
  const amount = how === 'half' ? Math.floor(n / 2) : n
  toast(`${how === 'heal' ? 'Healed' : 'Hit'} ${names.length} for ${amount}${how === 'half' ? ' (half)' : ''}.${skipped}`, () =>
    edit((l) => {
      for (const old of back.cs) {
        const x = l.combat.combatants.find((y) => y.id === old.id)
        if (!x) continue
        x.hp = old.hp
        x.tempHp = old.tempHp
        x.defeated = old.defeated
      }
      l.combat.activeId = back.activeId
      l.combat.round = back.round
    }),
  )
}

/** The bar for "Hit several": how many are ticked, the number, and what to do with it. */
export function HitSeveralBar({ count, onHit, onDone }: { count: number; onHit: (n: number, how: 'damage' | 'half' | 'heal') => void; onDone: () => void }) {
  const [amount, setAmount] = useState('')
  const n = parseInt(amount, 10)
  const ok = count > 0 && Number.isFinite(n) && n > 0
  const go = (how: 'damage' | 'half' | 'heal') => {
    if (!ok) return
    onHit(n, how)
    setAmount('')
  }
  return (
    <div className="hit-several row wrap" role="group" aria-label="Hit several">
      <span className="small">{count ? `${count} ticked` : 'Tick who’s hit'}</span>
      <input
        className="hp-input"
        inputMode="numeric"
        value={amount}
        placeholder="8"
        aria-label="Damage or healing for everyone ticked"
        onChange={(e) => setAmount(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && go('damage')}
      />
      <button className="small" disabled={!ok} onClick={() => go('damage')}>
        Damage
      </button>
      <button className="small" disabled={!ok} onClick={() => go('half')} title="Half damage, rounded down (a save made, say)">
        ½
      </button>
      <button className="small" disabled={!ok} onClick={() => go('heal')}>
        Heal
      </button>
      <button className="ghost small" onClick={onDone}>
        Done
      </button>
    </div>
  )
}

/** Fighters who are out of it, folded away; each can come back or be removed. */
export function DownList({ down, change, edit }: { down: Combatant[]; change: Change; edit: EditL }) {
  if (!down.length) return null
  return (
    <details className="down-list">
      <summary className="small">Down ({down.length})</summary>
      <ul>
        {down.map((c) => (
          <li key={c.id} className="row">
            <span className="combatant-name muted">{c.name}</span>
            <button className="small" onClick={() => change(c.id, (x) => void (x.defeated = false))}>
              Back in
            </button>
            <button
              className="ghost"
              aria-label={`Remove ${c.name}`}
              title="Remove"
              onClick={() =>
                removeWithUndo(
                  `${c.name} is out of the fight.`,
                  () => edit((l) => void (l.combat.combatants = l.combat.combatants.filter((x) => x.id !== c.id))),
                  () => edit((l) => void (l.combat.combatants.some((x) => x.id === c.id) || l.combat.combatants.push(c))),
                )
              }
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
    </details>
  )
}

/**
 * Damage and healing for one fighter, right on its token's card on the map (no trip back to the
 * Lectern): the same as one tick in "Hit several", with its note and Undo. A player character's
 * page gets the new number too, as at the Lectern (unless the GM keeps the tracker as a scratch copy).
 */
export function MapHitBox({ c, edit, toPage, thresholds }: { c: Combatant; edit: EditL; toPage?: (c: Combatant) => void; thresholds?: { major: number; severe: number } }) {
  const [n, setN] = useState('')
  const amount = Math.floor(Number(n))
  const tracked = c.hp != null || c.maxHp != null
  const hit = async (how: 'damage' | 'heal') => {
    if (!(amount > 0)) return
    // Each change (the hit, and its Undo) goes to the page as well.
    const withPage: EditL = async (fn) => {
      let after: Combatant | undefined
      await edit((l) => {
        fn(l)
        after = structuredClone(l.combat.combatants.find((x) => x.id === c.id))
      })
      if (after) toPage?.(after)
    }
    await hitSeveral(withPage, [c.id], amount, how, () => thresholds)
    setN('')
  }
  if (!tracked) return <span className="muted small">{c.name}’s hit points aren’t kept here.</span>
  return (
    <span className="row map-hit" role="group" aria-label={`Hit points of ${c.name}`}>
      <span className="small">
        HP {c.hp ?? c.maxHp}
        {c.maxHp != null ? ` / ${c.maxHp}` : ''}
        {c.tempHp ? ` (+${c.tempHp})` : ''}
      </span>
      <input
        className="hp-input"
        inputMode="numeric"
        value={n}
        onChange={(e) => setN(e.target.value.replace(/[^\d]/g, ''))}
        onKeyDown={(e) => e.key === 'Enter' && void hit('damage')}
        aria-label={`Damage or healing for ${c.name}`}
        placeholder="0"
      />
      <button type="button" className="small" disabled={!(amount > 0)} onClick={() => void hit('damage')}>
        Damage
      </button>
      <button type="button" className="small" disabled={!(amount > 0)} onClick={() => void hit('heal')}>
        Heal
      </button>
    </span>
  )
}
