import { useEffect, useState } from 'react'
import { Megaphone, X } from '@phosphor-icons/react'
import { newId, type Combatant, type Entity, type LecternState, type RollAnswer, type RollCall } from './db'
import { roll, rollName, typedRoll } from './dice'
import { Help } from './help'
import { removeWithUndo } from './undo'
import { Ico } from './icons'
import { LecternPanel } from './lecternPanel'
import { RollHow, TypedTag } from './diceRoller'
import { useTable } from './cloud/table'
import { callAdds, callBonus, callDie, callExpr, countedDice, goalWords, parseCall, passes, readCallDice } from './rollCall'
import { gameOf } from './sheetSetup'
import { firstName } from './firstName'
import { FIRST_POOL, PoolPicker } from './actionRollPicker'
import { writePool } from './actionRoll'

type Edit = (fn: (l: LecternState) => void) => unknown

/**
 * Players' results arrive on the live link: kept with the call so they last, and for "Ask for
 * initiative" put straight into the fight. On the Lectern itself, so it works with the panels folded.
 * Each answer fills a fighter's number once (the GM can type over it after); a phone fills a
 * character's number only the first time in a call, while the GM's own "Roll for them" or typed-in
 * real dice always do.
 */
export function useTakeAnswers(lectern: LecternState, edit: Edit, cloudId?: string) {
  const call = lectern.rollCall
  const { answers } = useTable(cloudId)
  const fresh = call ? answers.filter((a) => a.callId === call.id && !call.answers.some((x) => x.id === a.id)) : []
  const freshKey = fresh.map((a) => a.id).join(',')
  // What's still to go into the fight: answers to an initiative call that no fighter has taken yet.
  const due = call?.initiative ? call.answers.filter((a) => a.entityId && lectern.combat.combatants.some((c) => c.entityId === a.entityId && c.side === 'pc' && c.initAnswer !== a.id && (a.byGM || !c.initAnswer))) : []
  const dueKey = due.map((a) => a.id).join(',')
  useEffect(() => {
    if (!call || (!freshKey && !dueKey)) return
    const add = fresh.map(({ callId: _c, ...a }) => a as RollAnswer)
    edit((l) => {
      if (l.rollCall?.id !== call.id) return
      const have = new Set(l.rollCall.answers.map((a) => a.id))
      // A character's newer roll replaces an older one.
      for (const a of add) {
        if (have.has(a.id)) continue
        l.rollCall.answers = [...l.rollCall.answers.filter((x) => !(a.entityId && x.entityId === a.entityId)), a]
      }
      if (l.rollCall.initiative) fillInitiative(l)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freshKey, dueKey])
}

/** "Ask for initiative": each answer becomes its character's number in the fight (see useTakeAnswers). */
export function fillInitiative(l: LecternState) {
  for (const a of l.rollCall?.answers ?? []) {
    if (!a.entityId) continue
    for (const c of l.combat.combatants) {
      if (c.entityId !== a.entityId || c.side !== 'pc' || c.initAnswer === a.id || (!a.byGM && c.initAnswer)) continue
      c.init = a.total
      c.initAnswer = a.id
      c.initFrom = a.typed ? 'real' : a.byGM ? undefined : 'phone'
    }
  }
}

/**
 * "Ask for initiative": a roll call for the characters at the table tonight, who are put in the
 * fight if they aren't yet, with their numbers cleared so the answers fill them in.
 */
export function askForInitiative(
  l: LecternState,
  party: Entity[],
  fromEntity: (e: Entity) => Omit<Combatant, 'id'>,
  add: (l: LecternState, cs: Omit<Combatant, 'id'>[]) => void,
  /** The fight's way (src/initiativeRules.ts): what the phone adds ("Perception") and the die ("d10"). */
  how: { label: string; dice: string } = { label: 'Initiative', dice: 'd20' },
) {
  const missing = party.filter((e) => !l.combat.combatants.some((c) => c.entityId === e.id))
  if (missing.length) add(l, missing.map(fromEntity))
  for (const c of l.combat.combatants)
    if (c.side === 'pc' && c.entityId && party.some((e) => e.id === c.entityId)) {
      c.init = null
      c.initAnswer = undefined
      c.initFrom = undefined
    }
  l.rollCall = { id: newId(), label: how.label, dice: how.dice, to: party.map((e) => e.id), at: Date.now(), answers: [], initiative: true }
}

/**
 * The Lectern's "Call for a roll": type "@all roll perception 15" or fill in the boxes, and
 * players who are following live get a Roll button. Results come back into one list, marked
 * against the DC. Anyone not online can be rolled for here, with the bonus from their page.
 */
export function CallForRoll({ lectern, edit, party, live, system }: { lectern: LecternState; edit: Edit; party: Entity[]; live: boolean; /** The campaign's game: its die, and whether low is good. */ system?: string }) {
  const call = lectern.rollCall
  const [line, setLine] = useState('')
  const [label, setLabel] = useState('')
  // The game's own die until the GM types another.
  const [typedDice, setDice] = useState<string>()
  // Blades in the Dark: a kind of roll, a position and an effect, and everyone's own dots for the dice.
  const blades = gameOf(system) === 'blades'
  const [pool, setPool] = useState(FIRST_POOL)
  const dice = blades ? writePool(pool) : (typedDice ?? callDie(system))
  const example = blades ? '@all prowl risky' : gameOf(system) === 'coc' ? '@all roll spot hidden 50' : '@all roll perception 15'
  const under = readCallDice(dice, undefined, system).way === 'under'
  const [dc, setDc] = useState('')
  const [to, setTo] = useState<string[]>([])
  const [secret, setSecret] = useState(false)
  const [showDc, setShowDc] = useState(false)
  const [problem, setProblem] = useState('')
  const parsed = line.trim() ? parseCall(line, party, system) : null

  // A pool's number goes to players with the dice, whatever the tick says: said beside the tick (review-secrets N3).
  const counted = !showDc && countedDice(parsed ? parsed.dice : readCallDice(dice, undefined, system).dice, system)

  const start = (c: Omit<RollCall, 'id' | 'at' | 'answers'>) => {
    try {
      // (dice that are everyone's own are tried with one)
      roll(callExpr(c, 1))
    } catch (err) {
      return setProblem((err as Error).message)
    }
    setProblem('')
    edit((l) => void (l.rollCall = { ...c, id: newId(), at: Date.now(), answers: [] }))
    setLine('')
  }
  const fromLine = () => {
    if (!parsed) return setProblem(`Type what to roll for, like “${example}”.`)
    if (parsed.unknown.length) return setProblem(`No one in the party called ${parsed.unknown.map((u) => `“${u}”`).join(' or ')}.`)
    start({ label: parsed.label, dice: parsed.dice, dc: parsed.dc, way: parsed.way, secret: parsed.secret || secret || undefined, showDc: showDc || undefined, to: parsed.to })
  }

  const asked = call ? (call.to.length ? party.filter((e) => call.to.includes(e.id)) : party) : []
  const rollFor = (e: Entity) => {
    if (!call) return
    const r = roll(callExpr(call, callBonus(e, call)))
    answerFor(e, { id: newId(), entityId: e.id, who: firstName(e.name), expr: r.expr, total: r.total, detail: r.detail, crit: r.crit, outcome: r.outcome, byGM: true })
  }
  /** What they rolled on real dice, typed in by the GM. */
  const typedFor = (e: Entity, total: number) => {
    if (!call) return
    const r = typedRoll(total, call.label)
    answerFor(e, { id: newId(), entityId: e.id, who: firstName(e.name), expr: r.expr, total, detail: r.detail, typed: true, byGM: true })
  }
  const answerFor = (e: Entity, a: RollAnswer) =>
    edit((l) => {
      if (l.rollCall?.id !== call?.id || !l.rollCall) return
      l.rollCall.answers = [...l.rollCall.answers.filter((x) => x.entityId !== e.id), a]
    })

  return (
    <LecternPanel id="callroll" name="Call for a roll" keywords="ask roll check save perception dc everyone party" title={<><Ico as={Megaphone} /> Call for a roll <Help topic="callForRoll" /></>}>
      {call ? (
        <div className="roll-call">
          <div className="row spread">
            <strong>
              {call.label} <span className="muted small">{rollName(call.dice)}{call.dc !== undefined && ` · ${goalWords(call)}`}{call.secret && ' · secret'}</span>
            </strong>
            <button className="ghost small" title="Done: players’ Roll button goes away" onClick={() => removeWithUndo('Roll call closed.', () => edit((l) => void (l.rollCall = undefined)), () => edit((l) => void (l.rollCall = call)))}>
              <Ico as={X} /> Done
            </button>
          </div>
          {!asked.length && !call.answers.length && <p className="muted small">Nobody is at the table to ask yet: add player characters on the campaign’s page.</p>}
          <ul className="roll-call-results">
            {asked.map((e) => {
              const a = call.answers.find((x) => x.entityId === e.id)
              const pass = a ? passes(call, a.total) : undefined
              return (
                <li key={e.id} className={a ? (pass === true ? 'pass' : pass === false ? 'fail' : '') : 'waiting'}>
                  <span className="roll-call-who">{e.name}</span>
                  {a ? (
                    <span>
                      <b className="roll-total-small">{a.total}</b>{' '}
                      <span className="muted small">
                        {a.typed ? (
                          <>
                            <TypedTag />
                            {a.byGM && ' (by you)'}
                          </>
                        ) : (
                          <>
                            <RollHow expr={a.expr} detail={a.detail} />
                            {a.byGM && ' (you rolled)'}
                          </>
                        )}
                      </span>
                      {pass !== undefined && <span className="tag">{pass ? 'pass' : 'fail'}</span>}
                    </span>
                  ) : (
                    <span className="muted small">{live ? 'waiting…' : ''}</span>
                  )}
                  <span className="row roll-call-actions">
                    <TypedAnswer name={e.name} onAdd={(n) => typedFor(e, n)} />
                    <button className="ghost small" onClick={() => rollFor(e)} title={`Roll ${callExpr(call, callBonus(e, call))} for ${e.name}`}>
                      {a ? 'Reroll' : 'Roll for them'}
                    </button>
                  </span>
                </li>
              )
            })}
            {call.answers
              .filter((a) => !a.entityId || !asked.some((e) => e.id === a.entityId))
              .map((a) => (
                <li key={a.id}>
                  <span className="roll-call-who">{a.who}</span>
                  <span>
                    <b className="roll-total-small">{a.total}</b> <span className="muted small">{a.expr}</span>
                  </span>
                </li>
              ))}
          </ul>
          {asked.length > 0 && call.answers.length < asked.length && (
            <button className="small" onClick={() => asked.filter((e) => !call.answers.some((a) => a.entityId === e.id)).forEach(rollFor)}>
              Roll for everyone still waiting
            </button>
          )}
          {!live && asked.length > 0 && <p className="muted small">You’re not live, so players don’t see this. Roll for them here{callAdds(call) && <>; {callAdds(call) === 'dice' ? 'their dice' : 'bonuses'} come from their pages (a detail named “{call.label}”)</>}.</p>}
        </div>
      ) : (
        <>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault()
              fromLine()
            }}
          >
            <input
              value={line}
              onChange={(e) => {
                setLine(e.target.value)
                setProblem('')
              }}
              placeholder={example}
              aria-label="Call for a roll"
            />
            <button className="primary" disabled={!line.trim()}>
              Ask
            </button>
          </form>
          {parsed && (
            <p className="muted small">
              {parsed.to.length ? party.filter((e) => parsed.to.includes(e.id)).map((e) => firstName(e.name)).join(', ') : 'Everyone'} rolls <b>{parsed.label}</b> ({rollName(parsed.dice)}
              {parsed.dc !== undefined && `, ${goalWords(parsed)}`}){parsed.secret && ', secretly'}
            </p>
          )}
          <details className="small">
            <summary>Or fill it in</summary>
            <div className="roll-call-form">
              <div className="row wrap">
                <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={blades ? 'Prowl' : gameOf(system) === 'coc' ? 'Spot Hidden' : 'Perception'} aria-label="What for" />
                {!blades && (
                  <>
                    <input className="wide-dice" value={dice} onChange={(e) => setDice(e.target.value)} aria-label="Dice" />
                    <input className="hp-input" type="number" value={dc} onChange={(e) => setDc(e.target.value)} placeholder={under ? 'Skill' : 'DC'} aria-label={under ? 'The number to roll under' : 'DC'} />
                  </>
                )}
              </div>
              {blades && <PoolPicker value={pool} onChange={setPool} />}
              {party.length > 0 && (
                <div className="row wrap">
                  <label className="row">
                    <input type="checkbox" checked={!to.length} onChange={() => setTo([])} /> Everyone
                  </label>
                  {party.map((e) => (
                    <label key={e.id} className="row">
                      <input type="checkbox" checked={to.includes(e.id)} onChange={(ev) => setTo(ev.target.checked ? [...to, e.id] : to.filter((x) => x !== e.id))} /> {firstName(e.name)}
                    </label>
                  ))}
                </div>
              )}
              <button
                className="primary"
                disabled={!label.trim()}
                onClick={() => start({ label: label.trim(), ...readCallDice(dice, dc ? Number(dc) : undefined, system), secret: secret || undefined, showDc: showDc || undefined, to })}
              >
                Ask
              </button>
            </div>
          </details>
          <div className="row wrap small">
            <label className="row" title="Players don’t see each other’s results, only you do">
              <input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} /> Secret
            </label>
            {!blades && <label className="row" title={under ? 'Players see the number to roll under' : 'Players see the DC they need'}>
              <input type="checkbox" checked={showDc} onChange={(e) => setShowDc(e.target.checked)} /> {under ? 'Tell them the number' : 'Tell them the DC'}
            </label>}
          </div>
          {counted && <p className="muted small">Players see the number inside these dice: it’s how each die is counted.</p>}
          {problem && <p className="error small" role="alert">{problem}</p>}
        </>
      )}
    </LecternPanel>
  )
}

/** A small box for what a player's real dice showed, typed in by the GM ("Wren rolled 17"). */
function TypedAnswer({ name, onAdd }: { name: string; onAdd: (total: number) => void }) {
  const [v, setV] = useState('')
  const n = Number(v)
  return (
    <form
      className="row typed-answer"
      onSubmit={(e) => {
        e.preventDefault()
        if (v.trim() === '' || !Number.isFinite(n)) return
        onAdd(Math.round(n))
        setV('')
      }}
    >
      <input className="hp-input" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value)} placeholder="Dice" title={`What ${name}’s real dice showed: type it and press Enter`} aria-label={`What ${name}’s real dice showed`} />
    </form>
  )
}
