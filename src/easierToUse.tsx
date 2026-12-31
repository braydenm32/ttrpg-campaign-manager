import { useId } from 'react'
import { setLecternKeys, setNotesStay, setTextSize, TEXT_SIZES, useLecternKeys, useNotesStay, useTextSize } from './deviceChoices'
import { Help } from './help'

/**
 * The switches of src/deviceChoices.ts: World settings › This device for a GM, and Text size and the notes
 * again in “The look on this device” (src/lookPicker.tsx), where a player or a reader finds them.
 */

/** Text size: Normal, Large or Larger. The screen itself shows what each one does. */
export function TextSizePicker() {
  const size = useTextSize()
  const label = useId()
  return (
    <div className="theme-picker text-size">
      <span className="label" id={label}>
        Text size <Help topic="textSize" />
      </span>
      <div className="segmented" role="radiogroup" aria-labelledby={label}>
        {TEXT_SIZES.map(({ id, name }, at) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={size === id}
            className={size === id ? 'on' : ''}
            tabIndex={size === id ? 0 : -1}
            onClick={() => setTextSize(id)}
            onKeyDown={(e) => {
              // One Tab stop, as a set of choices is; the arrow keys move the choice.
              const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
              if (!step) return
              e.preventDefault()
              const next = (at + step + TEXT_SIZES.length) % TEXT_SIZES.length
              setTextSize(TEXT_SIZES[next].id)
              ;(e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus()
            }}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Notes along the foot of the screen stay until they are closed. */
export function NotesStayTick() {
  const on = useNotesStay()
  return (
    <div className="row help-toggle">
      <label className="check">
        <input type="checkbox" checked={on} onChange={(e) => setNotesStay(e.target.checked)} />
        <span>Keep notes until I close them</span>
      </label>
      <Help topic="notesStay" keep />
    </div>
  )
}

/** The Lectern's single-letter keys, here and in the Lectern's own list of them. */
export function LecternKeysTick() {
  const on = useLecternKeys()
  return (
    <div className="row help-toggle">
      <label className="check">
        <input type="checkbox" checked={on} onChange={(e) => setLecternKeys(e.target.checked)} />
        <span>Single-letter keys at the Lectern</span>
      </label>
      <Help topic="lecternKeys" keep />
    </div>
  )
}
