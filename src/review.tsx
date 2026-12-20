import { useState, type ReactNode } from 'react'
import { Eye, Lock, Warning } from '@phosphor-icons/react'
import { Modal } from './components'
import { Ico } from './icons'

/**
 * The app's own “are you sure?”: a short review in a dialog, with what players will get, what stays
 * hidden, a warning and the choices (src/reveal.tsx uses it before anything is revealed). Kept apart
 * from reveal.tsx so screens that only ask a question (the calendar, say) needn't load the showing code.
 */

export interface Review {
  title: string
  /** What players will get. */
  see?: ReactNode[]
  /** What stays with the GM. */
  kept?: ReactNode[]
  /** A warning worth reading first (names of GM-only pages in the text, say). */
  warn?: ReactNode
  /** Any other words, under the title. */
  note?: ReactNode
  /** The main button's words, and any other choices beside it (each answers with its value). */
  confirm: string
  others?: { label: ReactNode; value: string }[]
}

/**
 * A review step for one screen: `ask` opens it and answers with the button pressed ('ok', another
 * choice's value, or null for Cancel). Put `dialog` somewhere in the screen.
 */
export function useReview() {
  const [open, setOpen] = useState<{ r: Review; done: (v: string | null) => void }>()
  const ask = (r: Review) =>
    new Promise<string | null>((resolve) =>
      setOpen({
        r,
        done: (v) => {
          setOpen(undefined)
          resolve(v)
        },
      }),
    )
  const dialog = open ? <ReviewDialog review={open.r} onDone={open.done} /> : null
  return { ask, dialog }
}

function ReviewDialog({ review: r, onDone }: { review: Review; onDone: (v: string | null) => void }) {
  return (
    <Modal title={r.title} onClose={() => onDone(null)}>
      <div className="review-step">
        {r.note && <p className="small">{r.note}</p>}
        {!!r.see?.length && (
          <>
            <h3 className="small">
              <Ico as={Eye} /> Players will see
            </h3>
            <ul className="small">
              {r.see.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          </>
        )}
        {!!r.kept?.length && (
          <>
            <h3 className="small">
              <Ico as={Lock} /> Still kept from them
            </h3>
            <ul className="small muted">
              {r.kept.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          </>
        )}
        {r.warn && (
          <p className="secret-names small" role="status">
            <Ico as={Warning} /> {r.warn}
          </p>
        )}
        <div className="row end wrap review-step-buttons">
          <button type="button" onClick={() => onDone(null)}>
            Cancel
          </button>
          {r.others?.map((o) => (
            <button key={o.value} type="button" onClick={() => onDone(o.value)}>
              {o.label}
            </button>
          ))}
          <button type="button" className="primary" autoFocus onClick={() => onDone('ok')}>
            {r.confirm}
          </button>
        </div>
      </div>
    </Modal>
  )
}

