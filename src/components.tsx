import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type InputHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react'
import type { Visibility } from './db'
import { Ico } from './icons'
import { Eye, Lock } from '@phosphor-icons/react'
import { useWordsHere } from './building'
import { saving } from './undo'
import { forDevice } from './onPhone'

export function VisibilityToggle({
  value,
  onChange,
}: {
  value: Visibility
  onChange: (v: Visibility) => void
}) {
  const words = useWordsHere()
  return (
    <button
      type="button"
      className={`vis-toggle ${value}`}
      title={forDevice(value === 'gm' ? `${words.hidden}. Click to reveal it to ${words.them}.` : `${words.shown}. Click to make it ${words.hidden}.`)}
      onClick={() => onChange(value === 'gm' ? 'players' : 'gm')}
    >
      {value === 'gm' ? <><Ico as={Lock} /> {words.hidden}</> : <><Ico as={Eye} /> {words.shown}</>}
    </button>
  )
}

export function VisibilityBadge({ value }: { value: Visibility }) {
  // (“Private” in a worldbuilding world, and said to a screen reader too)
  const words = useWordsHere()
  return value === 'gm' ? (
    <span className="badge gm" role="img" aria-label={words.hidden} title={words.hidden}>
      <Ico as={Lock} />
    </span>
  ) : null
}

export function TagInput({ tags, onChange, placeholder = 'Add tag…' }: { tags: string[]; onChange: (t: string[]) => void; placeholder?: string }) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const t = draft.trim()
    if (t && !tags.includes(t)) onChange([...tags, t])
    setDraft('')
  }
  return (
    <div className="tag-input">
      {tags.map((t) => (
        <span key={t} className="tag">
          {t}
          <button type="button" onClick={() => onChange(tags.filter((x) => x !== t))} aria-label={`Remove ${t}`}>
            ×
          </button>
        </span>
      ))}
      <input
        value={draft}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault()
            add()
          }
        }}
        onBlur={add}
      />
    </div>
  )
}

/** The pop-ups open right now, topmost last: only that one answers Escape and Tab. */
const openDialogs: object[] = []

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'

/**
 * Everything on the page except the pop-up's own branch is switched off (`inert`), so Tab, taps from
 * a screen reader and typing can't reach what's behind it. Gives back what it switched off.
 */
function blockBehind(dialog: HTMLElement) {
  const switched: HTMLElement[] = []
  let node: HTMLElement | null = dialog
  while (node && node !== document.body) {
    const parent: HTMLElement | null = node.parentElement
    if (!parent) break
    for (const sibling of Array.from(parent.children) as HTMLElement[]) {
      // The Undo note and other live notes stay reachable.
      if (sibling === node || sibling.hasAttribute('inert') || sibling.matches('script, style, [role="status"], [aria-live]')) continue
      sibling.setAttribute('inert', '')
      switched.push(sibling)
    }
    node = parent
  }
  return () => switched.forEach((el) => el.removeAttribute('inert'))
}

/**
 * Keyboard care for a pop-up: it takes the focus when it opens (so Tab and screen readers start
 * inside it), Tab stays inside it, the page behind is switched off, Escape closes it, and the focus
 * goes back to what opened it afterwards.
 */
export function useDialog(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  // What had the focus before the pop-up drew: read while rendering, before a field inside takes it.
  const [opener] = useState(() => (typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null)))
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    const dialog = ref.current
    const me = {}
    openDialogs.push(me)
    if (dialog && !dialog.contains(document.activeElement)) dialog.focus()
    const unblock = dialog ? blockBehind(dialog) : undefined
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (openDialogs[openDialogs.length - 1] !== me) return
      if (e.key === 'Escape') {
        close.current()
        return
      }
      if (e.key !== 'Tab' || !dialog) return
      const stops = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0 && el.tabIndex >= 0)
      if (!stops.length) {
        e.preventDefault()
        dialog.focus()
        return
      }
      const first = stops[0]
      const last = stops[stops.length - 1]
      const at = document.activeElement
      if (e.shiftKey && (at === first || at === dialog || !dialog.contains(at))) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && (at === last || !dialog.contains(at))) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      openDialogs.splice(openDialogs.indexOf(me), 1)
      unblock?.()
      if (opener?.isConnected) opener.focus?.()
      // It was in a page's More menu, which has closed since: back to the More button.
      if (opener && document.activeElement !== opener) opener.closest('.page-actions')?.querySelector<HTMLElement>('.page-more-toggle')?.focus()
    }
  }, [opener])
  return ref
}

/**
 * Nudges a menu that would open past the left or right edge of the window back inside it, 8 px
 * from the edge (PAGES-2: a list's “+ New person ▾” opened off a phone's left edge). Narrower than
 * the window always; it keeps its own top.
 */
export function keepOnScreen(el: HTMLElement | null) {
  if (!el) return
  el.style.transform = ''
  const vw = document.documentElement.clientWidth
  el.style.maxWidth = `${vw - 16}px`
  const r = el.getBoundingClientRect()
  const dx = r.left < 8 ? 8 - r.left : r.right > vw - 8 ? Math.max(8 - r.left, vw - 8 - r.right) : 0
  if (dx) el.style.transform = `translateX(${Math.round(dx)}px)`
}

/**
 * A small pop-down menu (New page…): it closes on Escape (focus goes back to its button), when you
 * tap or click elsewhere, and when Tab leaves it; the arrow keys step through its items.
 * Spread `wrapProps` on the wrapper, `buttonProps` on the button and `menuProps` on the list.
 */
export function useMenu() {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: Event) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      wrap.current?.querySelector<HTMLElement>('button[aria-haspopup]')?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  const wrapProps = {
    ref: wrap,
    onBlur: (e: FocusEvent<HTMLElement>) => {
      // Only when focus lands somewhere else (Safari gives buttons no focus on a tap, so "nowhere" doesn't count).
      if (open && e.relatedTarget && !wrap.current?.contains(e.relatedTarget as Node)) setOpen(false)
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (!open || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
      const items = Array.from(wrap.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled), [role="menuitemradio"]') ?? [])
      if (!items.length) return
      e.preventDefault()
      const at = items.indexOf(document.activeElement as HTMLElement)
      const next = e.key === 'ArrowDown' ? (at + 1) % items.length : (at <= 0 ? items.length : at) - 1
      items[next].focus()
    },
  }
  const buttonProps = { 'aria-haspopup': 'menu' as const, 'aria-expanded': open, onClick: () => setOpen(!open) }
  const menuProps = { role: 'menu', onMouseLeave: () => setOpen(false), ref: keepOnScreen }
  return { open, setOpen, wrapProps, buttonProps, menuProps }
}

/**
 * Words typed into a form (a text box, a long text, the formatted editor): what the dialog asks about
 * before it throws them away. A tick or a pick isn't asked about, nor a search or an email address
 * (nothing there is writing to lose), nor a form that says so itself with `data-no-ask` (one that is
 * a quick question, like “What is here?”, where closing is an answer).
 */
function typedInForm(el: HTMLElement) {
  const form = el.closest?.('form')
  if (!form || form.getAttribute('role') === 'search' || form.hasAttribute('data-no-ask')) return false
  if (el.isContentEditable || el instanceof HTMLTextAreaElement) return true
  return el instanceof HTMLInputElement && ['text', 'url', 'number', 'tel', ''].includes(el.type)
}

/**
 * The shared dialog. Escape, its × and a click outside close it, except once words were typed into a
 * form inside it (one with its own Save) and not sent: then it asks once, “Keep editing”
 * or “Throw it away”, as the coat-of-arms maker does. The form's own Cancel and Save are their own
 * answer (they call the caller's onClose themselves). A form sent clears it.
 */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const typed = useRef(false)
  const [asking, setAsking] = useState(false)
  const leave = () => {
    if (typed.current && !asking) setAsking(true)
    else onClose()
  }
  const ref = useDialog(leave)
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && leave()}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={ref}
        tabIndex={-1}
        onInput={(e) => {
          if (typedInForm(e.target as HTMLElement)) typed.current = true
        }}
        onSubmit={() => {
          typed.current = false
          setAsking(false)
        }}
      >
        <header>
          <h2>{title}</h2>
          <button className="ghost" onClick={leave} aria-label="Close">
            ×
          </button>
        </header>
        {asking && (
          <div className="modal-leaving notice row wrap" role="alert">
            <span className="grow">What you changed here isn’t saved yet. Throw it away?</span>
            <button type="button" className="primary" autoFocus onClick={() => setAsking(false)}>
              Keep editing
            </button>
            <button type="button" onClick={onClose}>
              Throw it away
            </button>
          </div>
        )}
        {children}
      </div>
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}

/** While a screen loads: grey shapes where its title and text will be, instead of the word "Loading…" (which screen readers still hear). */
export function Skeleton() {
  return (
    <div className="skeleton" aria-busy="true">
      <span className="sr-only">Loading…</span>
      <div className="sk sk-title" />
      <div className="sk sk-line" />
      <div className="sk sk-line short" />
      <div className="sk sk-block" />
    </div>
  )
}

/**
 * A text box that keeps what you type locally and saves every change. Saved values come back a moment later,
 * so reading them straight back while typing would drop keystrokes. With `saveOn="leave"` it saves once,
 * when you press Enter or move on, for boxes whose value reorders a list (so rows don't jump while you type).
 * Each save lights any <SavedMark /> on screen. A multiline box with `grow` is as tall as its text,
 * so a long scene or note reads in full instead of scrolling inside a small box. With `follow`, words that
 * arrive from elsewhere while the box is open (a quick note, another device) come into it, with the caret left
 * where it was; `onCommit` is also given what the box held before the key, to tell the two apart.
 */
export function DraftText({
  value,
  onCommit,
  multiline,
  rows,
  saveOn,
  grow,
  follow,
  ...rest
}: { value: string; onCommit: (v: string, before: string) => unknown; follow?: boolean; multiline?: boolean; rows?: number; saveOn?: 'leave'; grow?: boolean } & Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange'
>) {
  const [draft, setDraft] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const shown = draft ?? value
  // With `follow`: this box's own saves come back a moment later; anything else is from elsewhere.
  const mine = useRef<string[]>([value])
  const caret = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (!follow) return
    const i = mine.current.lastIndexOf(value)
    if (i >= 0) return void (mine.current = mine.current.slice(i))
    mine.current = [value]
    setDraft((d) => {
      if (d === null || d === value) return d
      const at = box.current?.selectionStart ?? d.length
      caret.current = value.startsWith(d.slice(0, at)) ? at : value.endsWith(d.slice(at)) ? value.length - (d.length - at) : Math.min(at, value.length)
      return value
    })
  }, [follow, value])
  useLayoutEffect(() => {
    if (caret.current === undefined || !box.current) return
    box.current.setSelectionRange(caret.current, caret.current)
    caret.current = undefined
  }, [shown])
  useLayoutEffect(() => {
    const el = box.current
    if (!grow || !el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [grow, shown])
  // The same words need more lines in a narrower box (a drawer opens, a fight comes in beside the scene): fit it again.
  useEffect(() => {
    const el = box.current
    if (!grow || !el) return
    let width = el.clientWidth
    let gone = false
    const fit = () => {
      if (gone) return
      width = el.clientWidth
      el.style.height = 'auto'
      el.style.height = `${el.scrollHeight + 2}px`
    }
    const watch = new ResizeObserver(() => el.clientWidth !== width && fit())
    watch.observe(el)
    // The first measure can be taken in the stand-in letters, before the app's own have come.
    if (document.fonts?.status === 'loading') void document.fonts.ready.then(fit)
    // And a look with letters of its own fetches them only when it is put on: measure again once they are here.
    document.fonts?.addEventListener('loadingdone', fit)
    return () => {
      gone = true
      document.fonts?.removeEventListener('loadingdone', fit)
      watch.disconnect()
    }
  }, [grow])
  const props = {
    value: draft ?? value,
    // A save that failed keeps what was typed in the box (rather than showing the old text), so it isn't lost.
    onFocus: () => setDraft((d) => d ?? value),
    onBlur: () => {
      if (saveOn === 'leave' && draft !== null && draft !== value) {
        const v = draft
        saving(onCommit(v, value), () => setDraft((d) => d ?? v))
      }
      setDraft(null)
    },
    onChange: (e: { target: { value: string } }) => {
      const v = e.target.value
      setDraft(v)
      if (follow) mine.current.push(v)
      if (saveOn !== 'leave') saving(onCommit(v, shown), () => setDraft((d) => d ?? v))
    },
    ...(saveOn === 'leave' ? { onKeyDown: (e: { key: string; currentTarget: { blur: () => void } }) => e.key === 'Enter' && e.currentTarget.blur() } : {}),
  }
  return multiline ? (
    <textarea
      ref={box}
      rows={grow ? 1 : rows}
      placeholder={rest.placeholder}
      className={`${rest.className ?? ''} ${grow ? 'grow-text' : ''}`.trim() || undefined}
      aria-label={rest['aria-label']}
      title={rest.title}
      id={rest.id}
      autoFocus={rest.autoFocus}
      {...props}
    />
  ) : (
    <input {...rest} {...props} />
  )
}

