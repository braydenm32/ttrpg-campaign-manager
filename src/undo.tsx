import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowCounterClockwise, Check } from '@phosphor-icons/react'
import { useParams } from 'react-router-dom'
import { buildingWorlds } from './db'
import { Ico } from './icons'
import { useNotesStay } from './deviceChoices'
import { keepFocus } from './keepFocus'
import { pressesUndone } from './onePress'
import { resolveWorld } from './paths'

/**
 * Two quiet signs that the app did what you asked, shared by every screen:
 *
 * - toast(): a small note along the bottom ("Scene removed · Undo"). Quick removes happen at once
 *   and offer Undo for a few seconds instead of asking "are you sure?" first. One at a time: a new
 *   one replaces the last (its Undo is gone once it's off screen), so words a person must read
 *   (an alarm, a clash between devices) go through warnUntilClosed() instead. Things that can't be taken back
 *   once done (a player's question deleted on the server, a claim answered) wait instead: see
 *   afterUndo().
 * - markSaved() and <SavedMark />: a muted "Saved" by a title that autosaves, so you can tell your
 *   typing is kept without a Save button.
 */

export interface Toast {
  id: number
  text: string
  /** Puts things back. Leaving it out makes a plain note. */
  undo?: () => unknown
  /** The Undo button's words, if not "Undo". */
  undoLabel?: string
  /** Runs once the note goes without Undo being pressed (timed out, closed, replaced or the page left). */
  onGone?: () => unknown
  /** One more thing to press beside Undo (“Copy a link”, src/groupPost.tsx). It answers with what to add to the note's words; Undo stays. */
  also?: NoteExtra
  /** Still up past the time it holds things back (kept until it is closed, or with the mouse or the focus on it): what waited for it has happened. */
  over?: boolean
  /** What happened then, for the note to say: something it held back went to players, or it was carried out and can't be undone. */
  went?: 'players' | 'done'
}

/** A second button on a note: `run` answers with words to add to the note, and perhaps another button in its place. */
export interface NoteExtra {
  label: string
  run: () => Promise<{ said: string; next?: NoteExtra } | undefined>
}

let current: Toast | undefined
let nextId = 1
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

/** Lets the note before go: what it was holding back happens now. */
function letGo(t: Toast | undefined) {
  if (!t?.onGone) return
  const gone = t.onGone
  t.onGone = undefined
  void gone()
}

/** The half minute the note on screen may hold things back (HOLD_FOR). */
let holding: ReturnType<typeof setTimeout> | undefined

/** Shows a note along the bottom of the screen, with Undo if `undo` is given. */
export function toast(text: string, undo?: () => unknown, undoLabel?: string) {
  const before = current
  // (once it has put things back, the same button pressed again is a new press: src/onePress.ts)
  const back = undo && (async () => {
    try {
      await undo()
    } finally {
      pressesUndone()
    }
  })
  const id = nextId++
  current = { id, text, undo: back, undoLabel, also: takeExtra() }
  // Counted from here and not on the note itself, so nothing that keeps the note up (a mouse left lying on it, the focus) keeps players waiting.
  clearTimeout(holding)
  if (undo) holding = setTimeout(() => stopHolding(id), HOLD_FOR)
  letGo(before)
  emit()
  return current.id
}

/** A button waiting for the note that is about to say what was done (see alsoOnNextNote). */
let waitingExtra: { also: NoteExtra; timer: ReturnType<typeof setTimeout> } | undefined
function takeExtra() {
  const w = waitingExtra
  waitingExtra = undefined
  if (w) clearTimeout(w.timer)
  return w?.also
}

/**
 * Puts one more button on the note the screen is about to raise (what was shown, a recap revealed).
 * Where no note comes within a couple of seconds (an answer sent), `text` is said in one of its own.
 */
export function alsoOnNextNote(also: NoteExtra, text: string) {
  takeExtra()
  waitingExtra = { also, timer: setTimeout(() => toast(text), 2000) }
}

/** Whether a note with Undo is on screen now. */
export const undoShowing = () => !!current?.undo
/**
 * Whether what the note on screen can undo is still held back. Sync holds a page's reveal while it is
 * (see planPush in cloud/sync.ts), so Undo really takes the reveal back before players get it. However
 * long a note stays, it holds things for half a minute only: players must not wait on it.
 */
export const undoHolds = () => {
  asked = true
  return !!current?.undo && !current.over
}
/** Whether anyone asked while the note's end was told: only a reveal that was held back listens for it (syncWhenUndoGone in cloud/sync.ts). */
let asked = false
/** Whether the note toast() gave this id to is still the one on screen. */
export const toastShowing = (id: number) => !!id && current?.id === id
/** Hears every change of note (one shown, replaced or gone). Returns the way to stop listening. */
export const onToastChange = subscribe

/** Takes a note away (e.g. once what it offered to undo can't be undone any more). */
export function dismissToast(id?: number) {
  if (!current || (id !== undefined && current.id !== id)) return
  const t = current
  current = undefined
  letGo(t)
  emit()
}

/**
 * For things that can't be put back once done (they happen on the server, or tell a player): the
 * screen shows it done at once, with Undo, and `commit` only runs once the note has gone without
 * Undo being pressed. `undo` puts the screen back. Leaving the page in the meantime commits too.
 */
export function afterUndo(text: string, commit: () => unknown, undo: () => unknown) {
  const id = toast(text, () => {
    if (current?.id === id) current.onGone = undefined
    return undo()
  })
  current!.onGone = commit
  return id
}

// Closing or leaving the page carries out what's waiting, rather than losing it.
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => letGo(current))

/**
 * Does a quick remove at once and offers Undo: `remove` runs now, `restore` puts it back if Undo
 * is pressed. The words say what went, e.g. “Scene “Ambush at the ford” removed”.
 */
export async function removeWithUndo(text: string, remove: () => unknown, restore: () => unknown) {
  await remove()
  toast(text, restore)
}

/**
 * How long a note with Undo stays: long enough to look up from the table, see that the wrong thing went and
 * reach for Undo (PAGES-37). What it holds back (a page just revealed, an answer to a player) waits as long,
 * so Undo still really takes it back; ✕ on the note, or the next note, lets it go at once.
 */
const SHOW_FOR = 18_000
/** How long a note still on screen holds back a reveal, or what can't be taken back (an answer to a player). */
const HOLD_FOR = 30_000

/** The note stays up, but what waited for it happens now, and the note says so; where that can't be taken back, its Undo goes. */
function stopHolding(id: number) {
  const t = current
  if (!t || t.id !== id || t.over) return
  // (Undo had the keyboard's place: the note's ✕ takes it, not the top of the page)
  if (t.onGone && document.activeElement?.closest('.undo-toast')) keepFocus(() => document.querySelector<HTMLElement>('.undo-toast .undo-close'))
  current = { ...t, over: true, onGone: undefined, ...(t.onGone ? { undo: undefined, went: 'done' as const } : {}) }
  letGo(t)
  asked = false
  emit()
  if (asked && current?.id === id && !current.went) {
    current = { ...current, went: 'players' }
    emit()
  }
}

/** What a note says once its time to hold things back is up. */
const wentWords = (went: Toast['went'], building: boolean) =>
  went === 'done' ? ' This has gone through now, so it can’t be undone.' : went ? ` This goes to ${building ? 'your readers' : 'players'} now, and Undo still takes it back.` : ''

/**
 * How long a plain note stays (POLISH-13): long enough to read it, longer the more it says, at
 * least 4 s and at most 12 s. Other notes of their own (a roll at the Lectern) use it too.
 */
export const readFor = (text: string) => Math.min(12000, Math.max(4000, 1500 + text.length * 60))

/**
 * A warning that must not be missed (a save that failed, two devices changing the same thing): it
 * stays, above the ordinary note, until it is closed, and the next note doesn't replace it. A new
 * warning goes in front of the ones before, which wait their turn behind it (DATASAFE-1: none is
 * ever thrown out unread); the same words asked for again are shown once.
 */
interface Warning {
  id: number
  text: string
  /** Something to know rather than something that went wrong (an alarm): the ordinary note's colours. */
  calm?: boolean
  /** Runs once the person closes it. */
  onClose?: () => void
}
let warnings: Warning[] = []
export function warnUntilClosed(text: string, more: { calm?: boolean; onClose?: () => void } = {}) {
  const same = warnings.find((w) => w.text === text)
  warnings = [{ id: nextId++, text, calm: more.calm, onClose: more.onClose ?? same?.onClose }, ...warnings.filter((w) => w !== same)]
  emit()
}
/** Takes a waiting warning away unread, by its words (it was closed in another tab of this device). */
export function dropWarning(text: string) {
  if (!warnings.some((w) => w.text === text)) return
  warnings = warnings.filter((w) => w.text !== text)
  emit()
}
const closeWarning = (w: Warning) => {
  warnings = warnings.filter((x) => x !== w)
  emit()
  w.onClose?.()
}

function WarningNote() {
  const list = useSyncExternalStore(subscribe, () => warnings)
  const w = list[0]
  if (!w) return null
  return (
    <div key={w.id} className={`save-warning${w.calm ? ' calm' : ''}`} role="alert">
      <span>{w.text}</span>
      {list.length > 1 && <span className="save-warning-more">{list.length - 1} more</span>}
      <button className="ghost undo-close" aria-label="Close" onClick={() => closeWarning(w)}>
        ✕
      </button>
    </div>
  )
}

/**
 * How much of the window's foot the notes take, as `--note-room` on <html>: a tall dialog ends above it, so
 * a note never covers the buttons at its foot (FRAME-44, PAGES-37; `.modal` in src/index.css).
 */
function measureNotes() {
  const tops = [...document.querySelectorAll('.undo-toast, .save-warning')].map((n) => n.getBoundingClientRect()).filter((r) => r.height && r.top > window.innerHeight / 2).map((r) => r.top)
  const root = document.documentElement.style
  if (tops.length) root.setProperty('--note-room', `${Math.ceil(window.innerHeight - Math.min(...tops))}px`)
  else root.removeProperty('--note-room')
}

/** The note itself, drawn once in the world's frame (App.tsx), and on the front page (src/pages/Home.tsx). */
export function ToastHost() {
  const t = useSyncExternalStore(subscribe, () => current)
  const [busy, setBusy] = useState(false)
  // Hovering or focusing it keeps it up, so Undo doesn't vanish under your finger.
  const [held, setHeld] = useState(false)
  // “Keep notes until I close them”, picked on this device.
  const stay = useNotesStay()
  const { worldId } = useParams()
  const warning = useSyncExternalStore(subscribe, () => warnings)
  useLayoutEffect(() => {
    measureNotes()
    window.addEventListener('resize', measureNotes)
    return () => window.removeEventListener('resize', measureNotes)
  }, [t, warning])
  useEffect(() => () => void document.documentElement.style.removeProperty('--note-room'), [])
  const note = useRef<HTMLDivElement>(null)
  // Where the focus was before it came to the note: it goes back there when the note goes (A11Y-13).
  const from = useRef<HTMLElement | null>(null)
  const back = () =>
    keepFocus(() => {
      if (from.current?.isConnected) return from.current
      const heading = document.querySelector<HTMLElement>('main h1')
      heading?.setAttribute('tabindex', '-1')
      return heading
    })
  // Leaving the screens carries out what's waiting, as the note's timer would have, and takes that note away: its Undo is over.
  useEffect(
    () => () => {
      if (current?.onGone) dismissToast(current.id)
    },
    [],
  )
  useEffect(() => {
    if (!t || held || stay) return
    const timer = setTimeout(() => dismissToast(t.id), t.also ? Math.max(SHOW_FOR, readFor(t.text)) : t.undo ? SHOW_FOR : readFor(t.text))
    return () => clearTimeout(timer)
  }, [t, held, stay])
  // Alt+U goes to the note from anywhere but a box being typed in (on a Mac those keys write an accent): it stands at the foot of the page, a hundred presses of Tab away (A11Y-4).
  useEffect(() => {
    if (!t) return
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.code !== 'KeyU' || e.defaultPrevented) return
      if ((e.target as HTMLElement | null)?.closest?.('input:not([type="checkbox"], [type="radio"]), textarea, select, [contenteditable]:not([contenteditable="false"])')) return
      const to = note.current?.querySelector<HTMLElement>('button')
      if (!to) return
      e.preventDefault()
      to.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [t])
  // The live region is always on the page, empty, so a screen reader hears the note when its text arrives.
  return (
    <>
    <WarningNote />
    <div role="status" aria-live="polite" aria-atomic="true">
      {t && (
      <div
        key={t.id}
        ref={note}
        // On a phone the buttons go under the words, so those keep the width, when there are two of them, when
        // the way back is long ("Not started after all") or the words would run past two lines beside it (LOOK-23).
        className={`undo-toast${t.also || (t.undo && ((t.undoLabel?.length ?? 0) > 10 || t.text.length > 48 || t.went)) ? ' long-action' : ''}`}
        onMouseEnter={() => setHeld(true)}
        onMouseLeave={() => setHeld(false)}
        onFocus={(e) => {
          setHeld(true)
          if (!e.currentTarget.contains(e.relatedTarget)) from.current = e.relatedTarget as HTMLElement | null
        }}
        onBlur={() => setHeld(false)}
      >
        <span>
          {t.text}
          {wentWords(t.went, !!worldId && buildingWorlds.has(resolveWorld(worldId)))}
        </span>
        {t.also && (
          <button
            className="undo-button"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                const r = await t.also!.run()
                // (unless another note took its place meanwhile: the same note, with the words added and its Undo kept)
                if (r && current?.id === t.id) {
                  if (!r.next) back()
                  current = { ...current, text: `${current.text} ${r.said}`, also: r.next }
                  emit()
                }
              } finally {
                setBusy(false)
              }
            }}
          >
            {t.also.label}
          </button>
        )}
        {t.undo && (
          <button
            className="undo-button"
            disabled={busy}
            aria-keyshortcuts="Alt+U"
            title="Alt+U goes to this note"
            onClick={async () => {
              back()
              setBusy(true)
              try {
                await t.undo!()
              } finally {
                setBusy(false)
                setHeld(false)
                dismissToast(t.id)
              }
            }}
          >
            <Ico as={ArrowCounterClockwise} /> {t.undoLabel ?? 'Undo'}
          </button>
        )}
        <button
          className="ghost undo-close"
          aria-label="Close"
          onClick={() => {
            back()
            dismissToast(t.id)
          }}
        >
          ✕
        </button>
      </div>
      )}
    </div>
    </>
  )
}

// ——— "Saved" ———

let savedAt = 0
const savedListeners = new Set<() => void>()

/** Says a change was just saved: any <SavedMark /> on screen shows "Saved" for a moment. */
export function markSaved() {
  savedAt = Date.now()
  savedListeners.forEach((l) => l())
}

/**
 * True when a save failed because the device (the browser's storage) is full. The browser's own
 * refusal may be wrapped: inside another error, or among the failures of a change to several rows.
 */
export const outOfRoom = (err: unknown): boolean => {
  const e = err as { name?: unknown; message?: unknown; inner?: unknown; failures?: unknown } | null
  if (!e || typeof e !== 'object') return false
  if (/quota/i.test(`${String(e.name)} ${String(e.message)}`)) return true
  return (!!e.inner && e.inner !== e && outOfRoom(e.inner)) || (Array.isArray(e.failures) && e.failures.some((f) => f !== e && outOfRoom(f)))
}

/**
 * True when a save failed because the browser wouldn't keep, or couldn't read, a picture or another file
 * (Safari's "Error preparing Blob/File data…"). The save is taken back whole, so what was there is still there.
 */
export const fileRefused = (err: unknown): boolean => {
  const e = err as { name?: unknown; message?: unknown; inner?: unknown; failures?: unknown } | null
  if (!e || typeof e !== 'object') return false
  if (e.name === 'NotReadableError' || /\bblobs?\b/i.test(String(e.message))) return true
  return (!!e.inner && e.inner !== e && fileRefused(e.inner)) || (Array.isArray(e.failures) && e.failures.some((f) => f !== e && fileRefused(f)))
}

/** Failures a screen has already said in its own words, so the net below doesn't say them again. */
const said = new WeakSet<object>()

/**
 * Says plainly that a save failed (the same words as the map builder's): `what` is what wasn't
 * saved, e.g. “your changes to Ilse Marrow”.
 */
export function saveFailed(what: string, err: unknown) {
  if (err && typeof err === 'object') said.add(err)
  console.warn('Save failed', err)
  // It stays until it is closed: the one message that must not be missed (an Undo note after it doesn't take it away).
  warnUntilClosed(
    outOfRoom(err)
      ? `Couldn’t save ${what}: this device has run out of room. Free some space (old recordings, big files, or Recently deleted in World settings › Data and backups), then try again.`
      : fileRefused(err)
        ? `Couldn’t save ${what}: this browser didn’t take the picture or file that goes with it. What was there before is still here. Try again in a moment.`
        : `Couldn’t save ${what}. Try again in a moment.`,
  )
}

// The net under every save (DATASAFE-6): one that failed for want of room, or because the browser refused a
// picture, and that no screen caught, still says so. Without it a quick note, a new hook or a found item looked saved and was not.
if (typeof window !== 'undefined')
  window.addEventListener('unhandledrejection', (e) => {
    if (e.reason && typeof e.reason === 'object' && said.has(e.reason)) return
    if (outOfRoom(e.reason) || fileRefused(e.reason)) saveFailed('that', e.reason)
  })

/**
 * Runs a save and marks it saved once it's done (a value or a promise). A save that fails says so,
 * and `onFail` hears about it (a text box keeps what was typed, say).
 */
export function saving<T>(result: T, onFail?: () => void) {
  Promise.resolve(result).then(markSaved, (err) => {
    saveFailed('that', err)
    onFail?.()
  })
  return result
}

/** A muted "Saved ✓" that shows for a couple of seconds after each save, by a title or a box that autosaves. */
export function SavedMark({ className = '' }: { className?: string }) {
  const at = useSyncExternalStore(
    (l) => {
      savedListeners.add(l)
      return () => void savedListeners.delete(l)
    },
    () => savedAt,
  )
  const [shown, setShown] = useState(false)
  const first = useRef(at)
  useEffect(() => {
    if (at === first.current) return
    setShown(true)
    const t = setTimeout(() => setShown(false), 2200)
    return () => clearTimeout(t)
  }, [at])
  return (
    <span className={`saved-mark ${shown ? 'on' : ''} ${className}`} aria-live="polite">
      {shown && (
        <>
          <Ico as={Check} /> Saved
        </>
      )}
    </span>
  )
}
