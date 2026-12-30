import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Eye, Lock, Warning } from '@phosphor-icons/react'
import { Modal } from './components'
import { Ico } from './icons'
import { useWordsHere } from './building'
import { ScrollPart } from './scrollPart'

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
  /** A warning (names of GM-only pages in the text, say): first under the title, and the main button waits until all of it has been on the screen. */
  warn?: ReactNode
  /** Any other words, under the title. */
  note?: ReactNode
  /** A choice of the asker's own, under the lists (“Also show the 3 pins…”, src/pinsWithMap.tsx). */
  more?: ReactNode
  /** The main button's words, and any other choices beside it (each answers with its value). */
  confirm: string
  others?: { label: ReactNode; value: string }[]
  /** Cancel's words, if not “Cancel” (“Keep editing”, say); false for none (a box that only shows something). */
  cancel?: string | false
  /**
   * For something that can't be put back: the main button is drawn as a warning and Cancel has the
   * focus, so Enter or a stray tap keeps things as they are.
   */
  danger?: boolean
  /**
   * A labelled text box: the main button answers with the words typed (Enter does too). With `must`,
   * the main button waits until exactly those words are typed (“DELETE”, say).
   */
  input?: { label: string; value?: string; must?: string }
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

/*
 * The same question for code that isn't a screen (a plain function called from several screens) or
 * that would rather not hold a dialog of its own: askFirst() opens it in the one host the app mounts
 * near its root (<AskHost /> in App.tsx), so it shows over every screen, the master screen and the
 * table screen included. Questions asked while one is open wait their turn.
 */
type Asking = { id: number; r: Review; done: (v: string | null) => void }
let asking: Asking[] = []
let askId = 0
const askListeners = new Set<() => void>()
const askChanged = () => askListeners.forEach((l) => l())

/** Asks in the app's own dialog: answers with the button pressed ('ok', another choice's value, null for Cancel), or the words typed. */
export function askFirst(r: Review) {
  return new Promise<string | null>((resolve) => {
    const me: Asking = {
      id: ++askId,
      r,
      done: (v) => {
        asking = asking.filter((a) => a !== me)
        askChanged()
        resolve(v)
      },
    }
    asking = [...asking, me]
    askChanged()
  })
}

/** askFirst() for a plain yes or no: true only when the main button was pressed. */
export const sure = async (r: Review) => (await askFirst(r)) === 'ok'

/** Where askFirst()'s questions show: mounted once, at the app's root. */
export function AskHost() {
  const list = useSyncExternalStore(
    (l) => {
      askListeners.add(l)
      return () => void askListeners.delete(l)
    },
    () => asking,
  )
  const a = list[0]
  // Drawn last in the page, so it sits over any dialog already open (the history of a page, say).
  return a ? createPortal(<ReviewDialog key={a.id} review={a.r} onDone={a.done} />, document.body) : null
}

function ReviewDialog({ review: r, onDone }: { review: Review; onDone: (v: string | null) => void }) {
  // A worldbuilding world has readers, not players (WORLDBUILDING-2).
  const { building } = useWordsHere()
  const [typed, setTyped] = useState(r.input?.value ?? '')
  // The words scroll between the title and the buttons, which stay in view (review of build 1, 1). The
  // warning comes first; one too long for the window holds the main button back until its end has been seen.
  const warning = useRef<HTMLParagraphElement>(null)
  const [warned, setWarned] = useState(!r.warn)
  const [hold, setHold] = useState(false)
  useEffect(() => {
    const el = warning.current
    const part = el?.closest<HTMLElement>('.review-scroll')
    const box = el?.closest('.modal')
    if (!el || !part || !box) return
    const look = () => {
      // (the last lines before the edge are fading out, so they don't count as read: .more-below)
      const fading = part.classList.contains('more-below') || part.scrollHeight - part.clientHeight - part.scrollTop > 4 ? 26 : 0
      const edge = Math.min(part.getBoundingClientRect().bottom - fading, box.getBoundingClientRect().bottom, window.innerHeight)
      if (el.getBoundingClientRect().bottom <= edge + 1) {
        setWarned(true)
        stop()
      } else {
        setHold(true)
        // The arrow keys read on: the focus waits in the words, not on a button that can't be pressed yet.
        if (document.activeElement?.matches('.review-step-buttons *')) {
          part.tabIndex = 0
          part.focus()
        }
      }
    }
    const sizes = new ResizeObserver(look)
    sizes.observe(el)
    sizes.observe(part)
    window.addEventListener('scroll', look, true)
    const stop = () => {
      sizes.disconnect()
      window.removeEventListener('scroll', look, true)
    }
    return stop
  }, [])
  const ready = warned && (!r.input?.must || typed.trim().toUpperCase() === r.input.must.toUpperCase())
  const buttons = (
    <>
      {hold && !warned && <p className="review-hold small">Scroll to the end of the warning first.</p>}
      <div className="row end wrap review-step-buttons">
        {r.cancel !== false && (
          <button type="button" autoFocus={r.danger && !r.input} onClick={() => onDone(null)}>
            {r.cancel ?? 'Cancel'}
          </button>
        )}
        {r.others?.map((o) => (
          <button key={o.value} type="button" aria-disabled={!warned || undefined} onClick={() => warned && onDone(o.value)}>
            {o.label}
          </button>
        ))}
        {/* (aria-disabled while the warning is unread: a disabled button would lose the focus it opens with) */}
        <button
          type={r.input ? 'submit' : 'button'}
          className={r.danger ? 'danger' : 'primary'}
          autoFocus={!r.danger && !r.input}
          disabled={warned && !ready}
          aria-disabled={!warned || undefined}
          onClick={r.input ? undefined : () => warned && onDone('ok')}
        >
          {r.confirm}
        </button>
      </div>
    </>
  )
  return (
    <Modal title={r.title} onClose={() => onDone(null)}>
      <div className={`review-step review-asks${r.see?.length ? ' review-wide' : ''}`}>
        <ScrollPart className="review-scroll">
          {r.warn && (
            <p className="secret-names small" role="status" ref={warning}>
              <Ico as={Warning} /> {r.warn}
            </p>
          )}
          {r.note && <p className="small">{r.note}</p>}
          {!!r.see?.length && (
            <>
              <h3 className="small">
                <Ico as={Eye} /> {building ? 'Readers will see' : 'Players will see'}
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
          {r.more}
        </ScrollPart>
        {r.input ? (
          <form
            className="form"
            data-no-ask
            onSubmit={(e) => {
              e.preventDefault()
              if (ready) onDone(typed)
            }}
          >
            <label>
              <span>{r.input.label}</span>
              <input value={typed} autoFocus autoComplete="off" onFocus={(e) => e.target.select()} onChange={(e) => setTyped(e.target.value)} />
            </label>
            {buttons}
          </form>
        ) : (
          buttons
        )}
      </div>
    </Modal>
  )
}

