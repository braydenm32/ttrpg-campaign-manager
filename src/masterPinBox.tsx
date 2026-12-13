import { useState } from 'react'
import type { World } from './db'
import { db } from './db'
import { Help } from './help'
import { hasPin, PIN_LONGEST, pinShape, setMasterPin } from './masterPin'
import { toast } from './undo'
import './masterPinBox.css'

/**
 * World settings › Features › Master screen: the PIN that opens the master screen's GM corner
 * (src/masterPin.ts). Typed twice, or once with Show ticked; Change and Remove once it is set. Only the
 * owner (or a co-GM) of the world sees it: World settings is the GM's, and the PIN is kept in gmScreen.
 */

/**
 * The PIN boxes keep the digits hidden without being password boxes, so the browser doesn't offer to
 * save the PIN as a password (a plain text box drawn as dots, `-webkit-text-security`). A browser that
 * can't draw a text box as dots gets a password box (with autocomplete off) rather than showing the digits.
 */
const dotsDrawn = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('-webkit-text-security', 'disc')
const hiddenBox = { type: dotsDrawn ? 'text' : 'password', className: dotsDrawn ? 'master-pin-dots-box' : undefined } as const
/** Tells the browser and password keepers to leave these boxes be. */
const noKeeping = { autoComplete: 'off', 'data-1p-ignore': true, 'data-lpignore': 'true', 'data-form-type': 'other' } as const
export function MasterPinBox({ world }: { world: World }) {
  const kept = world.gmScreen?.masterPin
  const set = hasPin(kept)
  const [editing, setEditing] = useState(false)
  const [pin, setPin] = useState('')
  const [again, setAgain] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  // (a browser that can't make the scrambled code, outside a secure page: said, never kept as digits)
  const [failed, setFailed] = useState(false)
  const digits = (v: string) => v.replace(/[^0-9]/g, '').slice(0, PIN_LONGEST)
  const open = !set || editing
  const problem = failed ? 'The PIN couldn’t be kept in this browser. Try again, or set it from another browser or the app.' : !pin ? '' : pin.length >= 4 && !pinShape(pin) ? 'A PIN is 4 to 8 digits.' : !show && again.length >= pin.length && again !== pin ? 'The two PINs aren’t the same.' : ''
  const ready = pinShape(pin) && (show || again === pin) && !busy
  const clear = () => {
    setPin('')
    setAgain('')
    setEditing(false)
  }
  const save = async () => {
    if (!ready) return
    setBusy(true)
    setFailed(false)
    try {
      await setMasterPin(world.id, pin)
      clear()
      toast(set ? 'The master screen’s PIN is changed.' : 'The master screen’s PIN is set.')
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    const was = kept
    await setMasterPin(world.id, undefined)
    clear()
    // (Undo puts back the very same scrambled code: the digits were never here to put back)
    toast('The master screen’s PIN is removed: nobody can open its GM corner until you set one again.', () =>
      db.worlds
        .where('id')
        .equals(world.id)
        .modify((w) => {
          if (was && w.gmScreen) w.gmScreen.masterPin = was
        }),
    )
  }
  return (
    <div className="master-pin-box">
      <p className="master-pin-title">
        <strong>Master screen PIN</strong> <Help topic="masterPin" />
      </p>
      {!open ? (
        <p className="master-pin-set">
          <span>A PIN is set.</span>{' '}
          <button type="button" onClick={() => setEditing(true)}>
            Change
          </button>{' '}
          <button type="button" className="ghost" onClick={() => void remove()}>
            Remove
          </button>
        </p>
      ) : (
        <form
          className="master-pin-form"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <label>
            {set ? 'New PIN' : 'PIN'}
            <input
              {...(show ? { type: 'text' } : hiddenBox)}
              {...noKeeping}
              inputMode="numeric"
              maxLength={PIN_LONGEST}
              value={pin}
              onChange={(e) => {
                setFailed(false)
                setPin(digits(e.target.value))
              }}
              aria-describedby="master-pin-rule"
            />
          </label>
          {!show && (
            <label>
              Again
              <input {...hiddenBox} {...noKeeping} inputMode="numeric" maxLength={PIN_LONGEST} value={again} onChange={(e) => setAgain(digits(e.target.value))} />
            </label>
          )}
          <label className="inline-check">
            <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show
          </label>
          <button type="submit" className="primary" disabled={!ready}>
            {set ? 'Change the PIN' : 'Set the PIN'}
          </button>
          {editing && (
            <button type="button" className="ghost" onClick={clear}>
              Cancel
            </button>
          )}
          <small id="master-pin-rule" className="muted">
            4 to 8 digits.
          </small>
        </form>
      )}
      {problem && (
        <p className="small master-pin-problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  )
}
