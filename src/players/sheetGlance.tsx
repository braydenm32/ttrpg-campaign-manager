import { useState } from 'react'
import type { Entity, SheetField } from '../db'
import { plainLinks } from '../text'
import { cloudErrorMessage } from '../cloud/client'
import { isField, ticksOf, ticksText } from '../sheetSetup'
import { TickBoxes } from '../sheetSlots'
import { Help } from '../help'

export const HP_KEY = /^(hp|hit points|health)/i

type Detail = Entity['fields'][number]

/**
 * The numbers worth seeing at a glance. With a sheet (src/sheetSetup.ts phoneSheet), its "player's
 * phone" details the character has, in the sheet's order; with fewer than three, the rest guessed by
 * name (armour, hit points, level or class first), then any detail.
 */
export function keyNumbers(c: Entity, sheet: SheetField[] = []) {
  const facts = c.fields.filter((f) => !f.gm && f.key.trim() && f.value.trim())
  const fromSheet: Detail[] = []
  for (const x of sheet) {
    const f = c.fields.find((d) => !d.gm && !fromSheet.includes(d) && isField(x, d.key) && (d.value.trim() || x.kind === 'ticks'))
    if (f) fromSheet.push(f)
  }
  // Fewer than three from the sheet: the guesses fill up to three, as before there was a sheet.
  const want = [/^(ac|armou?r)/i, HP_KEY, /^(level|lvl)/i, /^class/i]
  const picked = [...fromSheet.slice(0, 8)]
  for (const f of want.flatMap((re) => facts.filter((f) => re.test(f.key.trim())).slice(0, 1))) if (picked.length < 3 && !picked.includes(f)) picked.push(f)
  for (const f of facts) if (picked.length < 3 && !picked.includes(f)) picked.push(f)
  return picked
}

/**
 * A character's key numbers as tiles: in the Common Room and at the top of their page. With
 * `onChangeHp` (the player's own character, in a joined copy) the hit points tile can be tapped to
 * change the number in place: "13/20" keeps its "/20" when you type a new current number.
 */
export function NumberTiles({
  c,
  sheet,
  onChangeHp,
  onSet,
}: {
  c: Entity
  /** The player character sheet's phone details (phoneSheet), so tiles follow it and tick boxes show as boxes. */
  sheet?: SheetField[]
  onChangeHp?: (value: string) => Promise<unknown>
  /** The player's own character: a tick box tile can be tapped (it saves that one detail). */
  onSet?: (detail: Detail, value: string) => Promise<unknown>
}) {
  const tiles = keyNumbers(c, sheet)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!tiles.length) return null
  const save = async (value: string) => {
    if (!onChangeHp) return
    setBusy(true)
    setError('')
    try {
      await onChangeHp(value)
      setEditing(false)
    } catch (err) {
      setError(cloudErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <dl className="number-tiles">
        {tiles.map((f, i) => {
          const x = sheet?.find((y) => isField(y, f.key))
          if (x?.kind === 'ticks') {
            const t = ticksOf(f.value, x.boxes)
            const max = t.max || x.boxes || 3
            return (
              <div key={i} className="tile-ticks">
                <dt>
                  {f.key}
                  {onSet && i === tiles.findIndex((y) => sheet?.find((z) => isField(z, y.key))?.kind === 'ticks') && <Help topic="sheetTicks" />}
                </dt>
                <dd>
                  <TickBoxes
                    n={t.n}
                    max={max}
                    label={f.key}
                    busy={busy}
                    onSet={
                      onSet
                        ? (n) => {
                            setBusy(true)
                            setError('')
                            onSet(f, ticksText(n, max))
                              .catch((err) => setError(cloudErrorMessage(err)))
                              .finally(() => setBusy(false))
                          }
                        : undefined
                    }
                  />
                </dd>
              </div>
            )
          }
          const editable = !!onChangeHp && HP_KEY.test(f.key.trim())
          // “13/20” (or “13 / 20 (temp 3)”): only the first number is typed over.
          const m = f.value.match(/^\s*(-?\d+)(.*)$/)
          return (
            <div key={i}>
              <dt>{f.key}</dt>
              <dd>
                {editable && editing ? (
                  <form
                    className="tile-edit"
                    onSubmit={(e) => {
                      e.preventDefault()
                      const typed = draft.trim()
                      if (typed) void save(m && /^-?\d+$/.test(typed) ? `${typed}${m[2]}` : typed)
                    }}
                  >
                    <input
                      autoFocus
                      inputMode="numeric"
                      value={draft}
                      aria-label={`New ${f.key}`}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
                    />
                    <button className="small primary" disabled={busy || !draft.trim()}>
                      {busy ? '…' : 'Save'}
                    </button>
                    <button type="button" className="small ghost" onClick={() => setEditing(false)} aria-label="Cancel">
                      ✕
                    </button>
                  </form>
                ) : editable ? (
                  <button
                    type="button"
                    className="link tile-value"
                    title={`Change your ${f.key}`}
                    onClick={() => {
                      setDraft(m ? m[1] : f.value)
                      setError('')
                      setEditing(true)
                    }}
                  >
                    {f.value} <span className="muted small">change</span>
                  </button>
                ) : (
                  plainLinks(f.value)
                )}
              </dd>
            </div>
          )
        })}
      </dl>
      {error && <p className="error small" role="alert">{error}</p>}
    </>
  )
}
