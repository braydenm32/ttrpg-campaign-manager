/**
 * The coat-of-arms maker: pick a shield, a field, a band or charges, and the picture and its blazon
 * are worked out as you go. Everything is in plain words with the herald's word beside it. The
 * classic rules come as advice with a change that mends each (never a wall), unless “Anything goes”.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowSquareOut, Copy, Shuffle } from '@phosphor-icons/react'
import { Modal } from '../components'
import type { World } from '../db'
import { Help } from '../help'
import { Ico } from '../icons'
import { toast } from '../undo'
import { adviceFor, complexity, fieldClass } from './advice'
import { ArmsPicture } from './ArmsPicture'
import { worldLook } from './look'
import { blazon } from './blazon'
import { CHARGES, CHARGE_GROUPS, CHARGE_GROUP_NAMES, artOf, chargeOf, posturesOf } from './charges'
import { ArmsSettings } from './ArmsSettings'
import { armsUrl } from './draw'
import {
  ALL_TINCTURES,
  ARRANGEMENT_NAMES,
  CLASSIC,
  DIVISIONS,
  DIVISION_NAMES,
  EDGE,
  EDGES,
  LINES,
  LINED_DIVISIONS,
  LINE_NAMES,
  ORDINARIES,
  ORDINARY,
  PATTERNS,
  PATTERN_NAMES,
  SHIELDS,
  SHIELD_NAMES,
  aroundCounts,
  arrangementsFor,
  blankArms,
  canCounterchange,
  isOrdinary,
  readArms,
  sameArms,
  tinctureOf,
  type Arms,
  type Arrangement,
  type EdgeKind,
  type Line,
  type Paint,
  type Tincture,
} from './model'
import { surprise } from './random'

/** A tincture that will show on the field as it is. */
function showing(arms: Arms): Tincture {
  const ground = fieldClass(arms.field)
  const used = new Set<Tincture>([arms.field.t, ...(arms.field.t2 ? [arms.field.t2] : [])])
  const pool: Tincture[] = ground === 'colour' ? ['or', 'argent'] : ground === 'metal' ? ['sable', 'gules', 'azure', 'vert'] : ['sable', 'gules', 'azure', 'or', 'argent']
  return pool.find((t) => !used.has(t)) ?? pool[0]
}

/** The colours to pick from, always shown as colours: in hatched ink the shield itself shows the lines that stand for each. */
function Swatches({ label, value, onPick, free, swap }: { label: string; value: Paint; onPick: (t: Paint) => void; free: boolean; swap?: boolean }) {
  const list = useMemo(() => {
    const base: Tincture[] = free ? [...ALL_TINCTURES] : [...CLASSIC]
    if (value !== 'counterchanged' && !base.includes(value)) base.push(value)
    return base
  }, [free, value])
  return (
    <div className="arms-swatches" role="group" aria-label={label}>
      {list.map((t) => (
        <button
          key={t}
          type="button"
          className={`arms-swatch ${value === t ? 'on' : ''}`}
          aria-pressed={value === t}
          aria-label={`${tinctureOf(t).plain} (${tinctureOf(t).word})`}
          title={`${tinctureOf(t).plain} (${tinctureOf(t).word})`}
          style={{ backgroundImage: `url("${armsUrl({ v: 1, shield: 'banner', field: { kind: 'plain', t } }, { look: 'flat', px: 64 })}")` }}
          onClick={() => onPick(t)}
        />
      ))}
      {swap && (
        <button type="button" className={`arms-swap ${value === 'counterchanged' ? 'on' : ''}`} aria-pressed={value === 'counterchanged'} onClick={() => onPick('counterchanged')} title="The field’s two colours, swapped across its line (counterchanged)">
          Swapped
        </button>
      )}
    </div>
  )
}

const Thumb = ({ what, posture }: { what: string; posture?: string }) => {
  const { art } = artOf(what, posture)
  return (
    <svg viewBox="0 0 100 100" width="34" height="34" aria-hidden="true">
      <path d={art.d} fill="currentColor" />
    </svg>
  )
}

/** A charge, picked from every charge the maker knows, by group or by typing. */
function ChargePick({ label, value, onPick, none }: { label: string; value: string | undefined; onPick: (id: string | undefined) => void; none?: string }) {
  const [open, setOpen] = useState(false)
  const [words, setWords] = useState('')
  const q = words.trim().toLowerCase()
  const found = q ? CHARGES.filter((c) => `${c.plain} ${c.word} ${c.also ?? ''} ${CHARGE_GROUP_NAMES[c.group]}`.toLowerCase().includes(q)) : CHARGES
  const now = value ? chargeOf(value) : undefined
  return (
    <div className="arms-charge-pick">
      <button type="button" className="arms-charge-now" aria-expanded={open} onClick={() => setOpen(!open)}>
        {value && <Thumb what={value} />}
        <span>
          <span className="muted small block">{label}</span>
          {value ? (now?.plain ?? value) : (none ?? 'Pick one')}
        </span>
      </button>
      {open && (
        <div className="arms-charges">
          <input type="search" value={words} onChange={(e) => setWords(e.target.value)} placeholder="Find a charge, e.g. lion" aria-label="Find a charge" />
          {none && (
            <button
              type="button"
              className="arms-none"
              onClick={() => {
                onPick(undefined)
                setOpen(false)
              }}
            >
              {none}
            </button>
          )}
          {CHARGE_GROUPS.map((g) => {
            const inGroup = found.filter((c) => c.group === g)
            if (!inGroup.length) return null
            return (
              <div key={g}>
                <div className="kicker">{CHARGE_GROUP_NAMES[g]}</div>
                <div className="arms-charge-grid">
                  {inGroup.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={c.id === value ? 'on' : ''}
                      aria-pressed={c.id === value}
                      title={`${c.plain} (${c.word})`}
                      onClick={() => {
                        onPick(c.id)
                        setOpen(false)
                        setWords('')
                      }}
                    >
                      <Thumb what={c.id} />
                      <span>{c.plain.replace(/ \(.*\)$/, '')}</span>
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
          {!found.length && <p className="muted small">No charge by that name. Try another word, like “bird” or “sword”.</p>}
        </div>
      )}
    </div>
  )
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="arms-row">
    <span>{label}</span>
    {children}
  </label>
)

function LineSelect({ value, onPick }: { value: Line | undefined; onPick: (l: Line | undefined) => void }) {
  return (
    <Row label="Its edge">
      <select value={value ?? 'plain'} onChange={(e) => onPick(e.target.value === 'plain' ? undefined : (e.target.value as Line))}>
        {LINES.map((l) => (
          <option key={l} value={l}>
            {LINE_NAMES[l]}
            {l === 'plain' ? '' : ` (${l})`}
          </option>
        ))}
      </select>
    </Row>
  )
}

export function ArmsMaker({ world, name, value, onSave, onClose }: { world: World; name: string; value: unknown; onSave: (arms: Arms | undefined) => void; onClose: () => void }) {
  const had = useMemo(() => readArms(value), [value])
  const [arms, setArms] = useState<Arms>(() => had ?? surprise(name || 'arms'))
  const [first] = useState(arms)
  const [leaving, setLeaving] = useState(false)
  const [rolls, setRolls] = useState(1)
  const look = worldLook(world)
  const free = !!world.gmScreen?.armsFree
  // Escape, the cross or a click outside asks before work is thrown away, and pressed again means Keep working
  // (PAGES-26: a second Escape threw the arms away). Only the button that says so throws them away.
  const leave = () => (sameArms(arms, first) ? onClose() : setLeaving(!leaving))
  const put = (fn: (a: Arms) => void) =>
    setArms((cur) => {
      const next = structuredClone(cur)
      fn(next)
      return readArms(next) ?? cur
    })

  const f = arms.field
  const main = arms.main
  const band = main && isOrdinary(main.what) ? ORDINARY[main.what] : undefined
  const charge = main && !band ? chargeOf(main.what) : undefined
  const around = arms.around
  const swap = canCounterchange(f)
  const words = blazon(arms)
  const advice = adviceFor(arms, free)
  const edgeOf = (k: EdgeKind) => arms.edge?.find((e) => e.what === k)
  const roundCounts = main ? aroundCounts(main, !!around?.chief) : []

  return createPortal(
    <Modal title="Coat of arms" onClose={leave}>
      <div className="arms-maker">
        <div className="arms-show">
          <div className="arms-stage">
            <ArmsPicture arms={arms} look={look} px={250} />
          </div>
          <p className="arms-blazon" aria-live="polite">
            {words}{' '}
            <button
              type="button"
              className="ghost small"
              title="Copy the blazon"
              aria-label="Copy the blazon"
              onClick={() => void navigator.clipboard?.writeText(words).then(() => toast('Blazon copied.'))}
            >
              <Ico as={Copy} />
            </button>
          </p>
          <div className="row">
            <button
              type="button"
              onClick={() => {
                setArms(surprise(`${name}/${rolls}/${arms.shield}`, arms.shield))
                setRolls(rolls + 1)
              }}
            >
              <Ico as={Shuffle} /> Surprise me
            </button>
            <button type="button" className="ghost" onClick={() => setArms({ ...blankArms(), shield: arms.shield })}>
              Start again
            </button>
          </div>
          {advice.length > 0 && (
            <ul className="arms-advice" aria-label="Advice">
              {advice.map((a) => (
                <li key={a.id}>
                  {a.text}{' '}
                  {a.fix && (
                    <button type="button" className="small" onClick={() => setArms(readArms(a.fix!.arms) ?? arms)}>
                      {a.fix.label}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!free && !advice.length && <p className="muted small arms-fine">Nothing a herald would quarrel with. How busy: {complexity(arms)} of 8.</p>}
          <div className="arms-settings">
            <ArmsSettings world={world} />
            <p className="muted small">
              Both are for every coat of arms in this world. <Help topic="armsRules" />{' '}
              <a href="https://heraldry.sca.org/sena.html" target="_blank" rel="noreferrer">
                A full set of rules, at the SCA <Ico as={ArrowSquareOut} />
              </a>
            </p>
          </div>
        </div>

        <div className="arms-controls">
          <fieldset>
            <legend>Shield</legend>
            <div className="arms-shields">
              {SHIELDS.map((s) => (
                <button key={s} type="button" className={arms.shield === s ? 'on' : ''} aria-pressed={arms.shield === s} title={SHIELD_NAMES[s]} aria-label={`${SHIELD_NAMES[s]} shield`} onClick={() => put((a) => void (a.shield = s))}>
                  <ArmsPicture arms={{ v: 1, shield: s, field: { kind: 'plain', t: 'argent' } }} look="flat" px={30} />
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend>Field (the background)</legend>
            <div className="segmented" role="group" aria-label="The field">
              {(['plain', 'per', 'varied'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  className={f.kind === k ? 'on' : ''}
                  aria-pressed={f.kind === k}
                  onClick={() =>
                    put((a) => {
                      const t2 = a.field.t2 ?? (tinctureOf(a.field.t).cls === 'metal' ? 'azure' : 'argent')
                      a.field = k === 'plain' ? { kind: 'plain', t: a.field.t } : k === 'per' ? { kind: 'per', t: a.field.t, t2, division: a.field.division ?? 'pale' } : { kind: 'varied', t: a.field.t, t2, pattern: a.field.pattern ?? 'paly' }
                    })
                  }
                >
                  {k === 'plain' ? 'One colour' : k === 'per' ? 'Split' : 'Patterned'}
                </button>
              ))}
            </div>
            {f.kind === 'per' && (
              <>
                <Row label="Split">
                  <select value={f.division} onChange={(e) => put((a) => void (a.field.division = e.target.value as (typeof DIVISIONS)[number]))}>
                    {DIVISIONS.map((d) => (
                      <option key={d} value={d}>
                        {DIVISION_NAMES[d].plain} ({DIVISION_NAMES[d].word.toLowerCase()})
                      </option>
                    ))}
                  </select>
                </Row>
                {f.division && LINED_DIVISIONS.includes(f.division) && <LineSelect value={f.line} onPick={(l) => put((a) => void (a.field.line = l))} />}
              </>
            )}
            {f.kind === 'varied' && (
              <Row label="Pattern">
                <select value={f.pattern} onChange={(e) => put((a) => void (a.field.pattern = e.target.value as (typeof PATTERNS)[number]))}>
                  {PATTERNS.map((p) => (
                    <option key={p} value={p}>
                      {PATTERN_NAMES[p].plain} ({PATTERN_NAMES[p].word.toLowerCase()})
                    </option>
                  ))}
                </select>
              </Row>
            )}
            <Swatches label={f.kind === 'plain' ? 'The field’s colour' : 'The field’s first colour'} value={f.t} onPick={(t) => t !== 'counterchanged' && put((a) => void (a.field.t = t))} free={free} />
            {f.kind !== 'plain' && <Swatches label="The field’s second colour" value={f.t2 ?? 'argent'} onPick={(t) => t !== 'counterchanged' && put((a) => void (a.field.t2 = t))} free={free} />}
            {f.kind === 'plain' && (
              <>
                <ChargePick
                  label="Strewn all over with"
                  none="Nothing strewn over it"
                  value={f.semy?.what}
                  onPick={(id) =>
                    put((a) => {
                      if (id) a.field.semy = { what: id, t: a.field.semy?.t ?? showing(a) }
                      else delete a.field.semy
                    })
                  }
                />
                {f.semy && <Swatches label="Their colour" value={f.semy.t} onPick={(t) => t !== 'counterchanged' && put((a) => void (a.field.semy!.t = t))} free={free} />}
              </>
            )}
          </fieldset>

          <fieldset>
            <legend>On it</legend>
            <div className="segmented" role="group" aria-label="What is on the field">
              <button
                type="button"
                className={!main ? 'on' : ''}
                aria-pressed={!main}
                onClick={() =>
                  put((a) => {
                    delete a.main
                    delete a.around
                  })
                }
              >
                Nothing
              </button>
              <button
                type="button"
                className={band ? 'on' : ''}
                aria-pressed={!!band}
                onClick={() =>
                  !band &&
                  put((a) => {
                    a.main = { what: 'fess', n: 1, t: main?.t ?? showing(a) }
                    delete a.around
                  })
                }
              >
                A band
              </button>
              <button
                type="button"
                className={main && !band ? 'on' : ''}
                aria-pressed={!!main && !band}
                onClick={() =>
                  (!main || band) &&
                  put((a) => {
                    a.main = { what: 'lion', n: 1, t: main?.t ?? showing(a) }
                    delete a.around
                  })
                }
              >
                Charges
              </button>
            </div>
            {main && band && (
              <>
                <Row label="Band">
                  <select
                    value={main.what}
                    onChange={(e) =>
                      put((a) => {
                        a.main = { ...a.main!, what: e.target.value }
                      })
                    }
                  >
                    {ORDINARIES.map((o) => (
                      <option key={o} value={o}>
                        {ORDINARY[o].plain} ({ORDINARY[o].word})
                      </option>
                    ))}
                  </select>
                </Row>
                {band.small && (
                  <Row label="How many">
                    <select value={main.n} onChange={(e) => put((a) => void (a.main!.n = Number(e.target.value)))}>
                      <option value={1}>One</option>
                      <option value={2}>Two narrow ones ({band.small})</option>
                      <option value={3}>Three narrow ones</option>
                    </select>
                  </Row>
                )}
                {band.lined && <LineSelect value={main.line} onPick={(l) => put((a) => void (a.main!.line = l))} />}
                <Swatches label="The band’s colour" value={main.t} onPick={(t) => put((a) => void (a.main!.t = t))} free={free} swap={swap && !main.on} />
                {main.n === 1 && main.t !== 'counterchanged' && (
                  <>
                    <ChargePick
                      label="On the band"
                      none="Nothing on the band"
                      value={main.on?.what}
                      onPick={(id) =>
                        put((a) => {
                          if (id) a.main!.on = { what: id, n: a.main!.on?.n ?? band.on[band.on.length > 1 ? 1 : 0], t: a.main!.on?.t ?? (tinctureOf(a.main!.t as Tincture).cls === 'metal' ? 'gules' : 'or') }
                          else delete a.main!.on
                        })
                      }
                    />
                    {main.on && (
                      <>
                        {band.on.length > 1 && (
                          <Row label="How many on it">
                            <select value={main.on.n} onChange={(e) => put((a) => void (a.main!.on!.n = Number(e.target.value)))}>
                              {band.on.map((n) => (
                                <option key={n}>{n}</option>
                              ))}
                            </select>
                          </Row>
                        )}
                        <Swatches label="Their colour" value={main.on.t} onPick={(t) => t !== 'counterchanged' && put((a) => void (a.main!.on!.t = t))} free={free} />
                      </>
                    )}
                  </>
                )}
              </>
            )}
            {main && !band && (
              <>
                <ChargePick
                  label="Charge"
                  value={main.what}
                  onPick={(id) =>
                    id &&
                    put((a) => {
                      // The new charge keeps the number, the colour and a set-out it can take; how the old one stood or lay goes.
                      const set = a.main!.arrangement
                      a.main = { what: id, n: a.main!.n, t: a.main!.t, ...(set && arrangementsFor(a.main!.n, chargeOf(id)?.long).includes(set) ? { arrangement: set } : {}) }
                    })
                  }
                />
                <Row label="How many">
                  <select value={main.n} onChange={(e) => put((a) => void (a.main = { ...a.main!, n: Number(e.target.value), arrangement: undefined }))}>
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </Row>
                {arrangementsFor(main.n, charge?.long).length > 1 && (
                  <Row label="Set out">
                    <select
                      value={main.arrangement ?? arrangementsFor(main.n, charge?.long)[0]}
                      onChange={(e) =>
                        put((a) => {
                          a.main!.arrangement = e.target.value as Arrangement
                          // Crossed things lie as the crossing has them.
                          if (a.main!.arrangement === 'crossed') delete a.main!.posture
                        })
                      }
                    >
                      {arrangementsFor(main.n, charge?.long).map((x) => (
                        <option key={x} value={x}>
                          {ARRANGEMENT_NAMES[x].plain}
                        </option>
                      ))}
                    </select>
                  </Row>
                )}
                {posturesOf(charge).length > 1 && main.arrangement !== 'crossed' && (
                  <Row label={charge?.long ? 'Lying' : 'Standing'}>
                    <select value={main.posture ?? posturesOf(charge)[0].id} onChange={(e) => put((a) => void (a.main!.posture = e.target.value || undefined))}>
                      {posturesOf(charge).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.plain}
                          {p.word ? ` (${p.word})` : ''}
                        </option>
                      ))}
                    </select>
                  </Row>
                )}
                {charge?.faces && (
                  <label className="arms-tick">
                    <input type="checkbox" checked={!!main.sinister} onChange={(e) => put((a) => void (a.main!.sinister = e.target.checked || undefined))} /> Facing the other way
                  </label>
                )}
                <Swatches label="Their colour" value={main.t} onPick={(t) => put((a) => void (a.main!.t = t))} free={free} swap={swap} />
              </>
            )}
          </fieldset>

          {main && roundCounts.length > 0 && (
            <fieldset>
              <legend>{band ? 'Either side of the band' : 'With it'}</legend>
              <ChargePick
                label={band ? 'Round the band' : main.n === 1 && !around?.chief ? 'Round it' : 'In a row along the top'}
                none="Nothing more"
                value={around?.what}
                onPick={(id) =>
                  put((a) => {
                    if (id) a.around = { what: id, n: a.around?.n ?? roundCounts[roundCounts.length > 1 ? 1 : 0], t: a.around?.t ?? showing(a), ...(a.around?.chief ? { chief: true } : {}) }
                    else delete a.around
                  })
                }
              />
              {around && (
                <>
                  {roundCounts.length > 1 && (
                    <Row label="How many">
                      <select value={around.n} onChange={(e) => put((a) => void (a.around!.n = Number(e.target.value)))}>
                        {roundCounts.map((n) => (
                          <option key={n}>{n}</option>
                        ))}
                      </select>
                    </Row>
                  )}
                  {!band && main.n === 1 && (
                    <label className="arms-tick">
                      <input type="checkbox" checked={!!around.chief} onChange={(e) => put((a) => void (a.around = { ...a.around!, chief: e.target.checked || undefined, n: 3 }))} /> In a row along the top, not round it
                    </label>
                  )}
                  <Swatches label="Their colour" value={around.t} onPick={(t) => put((a) => void (a.around!.t = t))} free={free} swap={swap} />
                </>
              )}
            </fieldset>
          )}

          <fieldset>
            <legend>Round the edge</legend>
            {EDGES.map((k) => {
              const e = edgeOf(k)
              const info = EDGE[k]
              return (
                <div key={k} className="arms-edge">
                  <label className="arms-tick">
                    <input
                      type="checkbox"
                      checked={!!e}
                      onChange={(ev) =>
                        put((a) => {
                          const rest = (a.edge ?? []).filter((x) => x.what !== k)
                          a.edge = ev.target.checked ? [...rest, { what: k, t: showing(a) }] : rest
                        })
                      }
                    />{' '}
                    {info.plain} <span className="muted">({info.word})</span>
                  </label>
                  {e && (
                    <>
                      <Swatches label={`The ${info.word}’s colour`} value={e.t} onPick={(t) => t !== 'counterchanged' && put((a) => void (a.edge!.find((x) => x.what === k)!.t = t))} free={free} />
                      {info.lined && <LineSelect value={e.line} onPick={(l) => put((a) => void (a.edge!.find((x) => x.what === k)!.line = l))} />}
                      <ChargePick
                        label={`On the ${info.word}`}
                        none={`Nothing on the ${info.word}`}
                        value={e.on?.what}
                        onPick={(id) =>
                          put((a) => {
                            const mine = a.edge!.find((x) => x.what === k)!
                            if (id) mine.on = { what: id, n: mine.on?.n ?? info.on[info.on.length - 1], t: mine.on?.t ?? (tinctureOf(mine.t).cls === 'metal' ? 'gules' : 'or') }
                            else delete mine.on
                          })
                        }
                      />
                      {e.on && (
                        <>
                          {info.on.length > 1 && (
                            <Row label="How many on it">
                              <select value={e.on.n} onChange={(ev) => put((a) => void (a.edge!.find((x) => x.what === k)!.on!.n = Number(ev.target.value)))}>
                                {info.on.map((n) => (
                                  <option key={n}>{n}</option>
                                ))}
                              </select>
                            </Row>
                          )}
                          <Swatches label="Their colour" value={e.on.t} onPick={(t) => t !== 'counterchanged' && put((a) => void (a.edge!.find((x) => x.what === k)!.on!.t = t))} free={free} />
                        </>
                      )}
                    </>
                  )}
                </div>
              )
            })}
          </fieldset>
        </div>
      </div>
      {/* As every window ends: the way out, then the main button, at the right (10.3a). Taking the arms off stands apart, at the left. */}
      <div className="row end arms-foot">
        {leaving && (
          <p className="arms-leaving" role="alert">
            These arms aren’t on the page yet. Use them, or throw them away?
          </p>
        )}
        {had && (
          <button type="button" className="ghost arms-off" onClick={() => onSave(undefined)}>
            Take the arms off
          </button>
        )}
        {leaving ? (
          <>
            <button type="button" className="ghost" onClick={() => setLeaving(false)}>
              Keep working
            </button>
            <button type="button" onClick={onClose}>
              Throw them away
            </button>
          </>
        ) : (
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        )}
        <button type="button" className="primary" onClick={() => onSave(arms)}>
          Use these arms
        </button>
      </div>
    </Modal>,
    document.body,
  )
}
