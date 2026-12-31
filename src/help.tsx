import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useParams } from 'react-router-dom'
import { buildingWorlds } from './db'
import { resolveWorld } from './paths'
import { Eye, Lock } from '@phosphor-icons/react'
import { Ico } from './icons'
import { useViewMode } from './viewMode'
import { forDevice } from './onPhone'
import { toast } from './undo'
import type { HelpTopic } from './helpText'

export type { HelpTopic }

/**
 * Help tips: a small "?" next to each feature that explains it in a sentence or two.
 * Hover or focus to read on a computer, tap on a phone. Tips can be switched off (and back on in
 * World settings) once you know your way around; the setting is per device.
 *
 * The words themselves (src/helpText.ts, a quarter of a megabyte) are fetched when they are first
 * needed: a quiet moment after a world opens (useHelpTextSoon, in src/App.tsx), or at once by the
 * first "?" opened before then. Somebody who only sees the front page or an invite never fetches them
 * (SPEED-10). Until they are here a tip reads "…" and a button's hover text (useTips) is empty; both
 * fill in by themselves.
 */
type Texts = typeof import('./helpText')
type Words = Partial<Record<HelpTopic, string>>
let texts: Texts | undefined
let loading: Promise<void> | undefined
const textListeners = new Set<() => void>()
/** Fetches the tips' words, once. Safe to call often. */
export function loadHelpText() {
  loading ??= import('./helpText').then(
    (t) => {
      texts = t
      textListeners.forEach((l) => l())
      keepForOffline()
    },
    () => {
      // Offline before they were kept: asked for again by the next "?" opened.
      loading = undefined
    },
  )
  return loading
}
/**
 * The words are left out of what the offline copy fetches up front (vite.config.ts), and it keeps them the
 * next time they are asked for. On the very first visit it isn't at work yet, so they are put with its
 * other later parts here: tips can then be read offline from the first evening on.
 */
function keepForOffline() {
  if (!import.meta.env.PROD || !('caches' in window) || !('serviceWorker' in navigator) || navigator.serviceWorker.controller) return
  const at = performance.getEntriesByType('resource').find((r) => /\/assets\/helpText-[\w-]+\.js$/.test(r.name))?.name
  if (at) void caches.open('later-parts').then((c) => c.add(at)).catch(() => undefined)
}
/** Fetches the words once the browser has a quiet moment: for the frame of an open world. */
export function useHelpTextSoon() {
  useEffect(() => {
    const later = () => void loadHelpText()
    if ('requestIdleCallback' in window) {
      const n = requestIdleCallback(later, { timeout: 3000 })
      return () => cancelIdleCallback(n)
    }
    const t = setTimeout(later, 800)
    return () => clearTimeout(t)
  }, [])
}
const useTexts = () =>
  useSyncExternalStore(
    (l) => {
      textListeners.add(l)
      return () => textListeners.delete(l)
    },
    () => texts,
    () => undefined,
  )
const NO_WORDS: { HELP: Words; BUILDING_HELP: Words; PLAYER_HELP: Words } = { HELP: {}, BUILDING_HELP: {}, PLAYER_HELP: {} }
/**
 * The tips' words for a button's hover text (`title={HELP.search}`): empty until they have been
 * fetched, then the screen draws again with them.
 */
export function useTips(): { HELP: Words; BUILDING_HELP: Words; PLAYER_HELP: Words } {
  return useTexts() ?? NO_WORDS
}

const KEY = 'codex.help'
const listeners = new Set<() => void>()
const read = () => {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}
/** Whether the "?" tips are on, on this device (for a one-off look; screens use useHelpTips). */
export const readHelpTips = read
export function setHelpTips(on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, 'off')
  } catch {
    // Storage blocked: tips stay as they are.
  }
  listeners.forEach((l) => l())
}
export function useHelpTips() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    read,
    () => true,
  )
}

/**
 * Where a "?" shows: beside a title (a heading, a panel's or a section's name, a folding summary, a
 * box's label, a bar's bold name), or at the end of a line of explanation. A "?" anywhere else,
 * beside a button, stays out of the way: the title above it already explains that part of the
 * screen. `keep` shows one anyway (the sidebar's "How the menus work"). tests/help-tips.spec.ts
 * opens every screen and fails when a tip can't show anywhere (unless it's listed there as quiet).
 */
const TITLE = 'h1, h2, h3, h4, h5, h6, legend, summary, label, .label, .text-field > span, p, small, strong, [role=heading], .help-keep'
/** A bar or row named by a bold word or two before the "?" ("Combatants ?"), or by a map's name, the title of its bar. */
const NAMED_BY = 'strong, b, [role=heading], .map-title'
const besideTitle = (el: HTMLElement) => {
  for (let x = el.previousElementSibling; x; x = x.previousElementSibling) if (x.matches(NAMED_BY)) return x
  return undefined
}

/** An element's words as a screen reader has them, without any “?” (or a box's own value) in them. */
function wordsOf(el: Element): string {
  let s = ''
  for (const n of el.childNodes) {
    if (n.nodeType === Node.TEXT_NODE) s += n.textContent
    if (!(n instanceof Element) || n.matches('.help, [aria-hidden="true"], [hidden], input, select, textarea, option')) continue
    s += ` ${n.getAttribute('aria-label') ?? n.getAttribute('alt') ?? wordsOf(n)} `
  }
  return s.replace(/\s+/g, ' ').trim()
}
/**
 * For a “?” beside no title: the named set of buttons it follows, or the named part of the screen it is
 * in. Never a plain button's words: a “?” called “Cancel…” beside Cancel would be taken for it.
 */
const GROUP = '[role=group][aria-label], [role=radiogroup][aria-label]'
const placeOf = (el: Element) => (el.previousElementSibling?.matches(GROUP) ? el.previousElementSibling : el.parentElement?.closest('[aria-label]'))?.getAttribute('aria-label') ?? ''
const BOX = 'input:not([type="hidden"]), select, textarea'
const HEADING = 'h1, h2, h3, h4, h5, h6, legend, summary, [role=heading]'

/**
 * A “?” is never left alone at the start of a line, its word on the line above (LOOK-15). The space
 * a screen writes before its tip (“Backups <Help />”) becomes one that doesn't break, here on the page
 * itself so that no screen has to remember it; `.help.tied` in src/index.css does the rest (a joiner
 * before the button, which a browser would otherwise break before whatever the space). React writes
 * the words again only when they change, and then this runs again with the tip.
 */
function tieToWord(help: HTMLElement) {
  const before = help.previousSibling
  if (before?.nodeType !== Node.TEXT_NODE) return
  const text = before.nodeValue ?? ''
  const tied = text.replace(/[ \t\n]+$/, '\u00a0')
  if (tied !== text) before.nodeValue = tied
}

/**
 * What a screen reader gets for a “?” (A11Y-10): its button is read with what it is about (“What’s
 * this? Status”: a description, so that it never answers to the name of the box or button beside it), the heading it stands in is read without it, and a label it stands in belongs to the
 * label's own box, by name and by a click on its words, not to the “?” (the first button in a label
 * takes it otherwise). Done on the page itself, so every label and heading with a tip has it. Gives
 * back how to undo it, for when the tips are switched off.
 */
function nameAround(help: HTMLElement): (() => void) | undefined {
  const button = help.querySelector<HTMLElement>('.help-button:not(.help-words)')
  const title = help.parentElement?.closest<HTMLElement>(TITLE) ?? besideTitle(help)
  const label = help.closest('label')
  // A row of buttons that keeps its “?” is no title: its words are its buttons' (“3 pages ticked Reveal (2) Hide…”).
  const keptBar = !!title?.matches('.help-keep') && !!title.querySelector('button:not(.help-button)')
  // In a label: the words the “?” stands with (“Status ?”), not all the label holds. Beside no title: the part of the screen it is in.
  const about = (label && wordsOf(help.parentElement!)) || (title && !keptBar && wordsOf(label ?? title)) || ((!title || keptBar) && placeOf(help))
  if (!about) return
  const short = about.length > 60 ? `${about.slice(0, 58).replace(/\s+\S*$/, '')}…` : about
  button?.setAttribute('aria-description', short.replace(/[:?.]$/, ''))
  const undo: (() => void)[] = []
  const nameIt = (el: Element, name: string) => {
    if (el.hasAttribute('aria-labelledby') || (el.hasAttribute('aria-label') && el.getAttribute('data-named') !== 'tip')) return
    el.setAttribute('aria-label', name)
    el.setAttribute('data-named', 'tip')
    undo.push(() => (el.removeAttribute('aria-label'), el.removeAttribute('data-named')))
  }
  if (label) {
    const box = Array.from(label.querySelectorAll<HTMLElement>(BOX)).find((x) => !x.closest('.help'))
    if (box) {
      nameIt(box, about)
      if (!label.htmlFor || label.dataset.named) {
        if (!box.id) box.id = `${help.dataset.tip}-box`
        label.htmlFor = box.id
        label.dataset.named = 'tip'
        undo.push(() => (label.removeAttribute('for'), delete label.dataset.named))
      }
    }
  } else if (title?.matches(HEADING) && !title.querySelector(BOX)) nameIt(title, about)
  return () => undo.forEach((f) => f())
}

/** Words in a tip's short view at most, and a tip short enough to show whole (WORDS-3). */
export const SHORT_WORDS = 40
const WHOLE_WORDS = 50
const words = (s: string) => s.split(/\s+/).filter(Boolean).length

/** A tip's words with the lock and the eye drawn as the app's own line icons (FRAME-40): the texts name them by 🔒 and 👁. */
const drawn = (text: string) => text.split(/(🔒|👁)/u).map((s, i) => (s === '🔒' ? <Ico key={i} as={Lock} /> : s === '👁' ? <Ico key={i} as={Eye} /> : s))

/**
 * A tip's opening, and the rest ('' for a short tip). A sentence ends at . ! ? or … (after any
 * closing quote or bracket) followed by a space and a capital, a number, an opening quote or
 * bracket, or 🔒. The tip shows its first two sentences, and “More” opens the rest (the owner's 19a,
 * December 2026), so the opening is really short: a tip of 50 words or fewer shows whole, and the
 * second sentence is left for More when the two together would pass 40 words (WORDS-3). Nothing in
 * a tip is rewritten for it.
 */
export function tipParts(text: string): [string, string] {
  if (words(text) <= WHOLE_WORDS) return [text, '']
  let n = 0
  let cut = 0
  for (const m of text.matchAll(/[.!?…][”’"')\]]*\s+(?=[A-Z0-9“‘"'(🔒])/gu)) {
    const at = m.index + m[0].length
    if (n && words(text.slice(0, at)) > SHORT_WORDS) break
    cut = at
    if (++n === 2) break
  }
  return cut ? [text.slice(0, cut).trimEnd(), text.slice(cut)] : [text, '']
}

export function Help({ topic, text, keep, words }: { topic?: HelpTopic; text?: string; keep?: boolean; words?: string }) {
  const on = useHelpTips()
  const tips = useTexts()
  const [byTitle, setByTitle] = useState<boolean>()
  const { isGM } = useViewMode()
  // A worldbuilding world (the Sidebar's useBuilding keeps the list) reads in its own words.
  const { worldId: inWorld = '' } = useParams()
  const [open, setOpenState] = useState(false)
  const [pinned, setPinned] = useState(false)
  // “More” pressed: the whole tip, in a wider box, until it closes (kept in a ref too, for measuring).
  const [whole, setWholeState] = useState(false)
  const wide = useRef(false)
  const setWhole = (v: boolean) => {
    wide.current = v
    setWholeState(v)
  }
  const [place, setPlace] = useState<{ left: number; width: number; top?: number; bottom?: number; maxHeight: number }>()
  const ref = useRef<HTMLSpanElement>(null)
  const bubble = useRef<HTMLSpanElement>(null)
  const id = useId()
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined)
  // The bubble is placed in fixed position, kept inside the window on narrow phones.
  const measure = () => {
    if (!ref.current) return
    const r = ref.current.getBoundingClientRect()
    // One width for the short view and the whole tip, so “More” only ever adds lines (WORDS-3).
    const width = Math.min(440, window.innerWidth - 24)
    const left = Math.max(8, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 12))
    // Below the "?" when there's room, otherwise above it (the sidebar's "Viewing as" sits at the bottom).
    // A long tip that would run off the bottom (a phone, half way down a page) goes above when there is
    // more room there, and scrolls inside whichever room it gets, so its end can always be read.
    const roomBelow = window.innerHeight - r.bottom - 14
    const roomAbove = r.top - 14
    const tall = bubble.current?.scrollHeight ?? 0
    const below = (roomBelow > 166 || r.top < 180) && !(tall > roomBelow && roomAbove > roomBelow)
    setPlace(below ? { left, width, top: r.bottom + 6, maxHeight: Math.max(120, roomBelow) } : { left, width, bottom: window.innerHeight - r.top + 6, maxHeight: Math.max(120, roomAbove) })
  }
  const shut = () => {
    setOpenState(false)
    setWhole(false)
  }
  const setOpen = (v: boolean) => {
    clearTimeout(closing.current)
    if (!v) return shut()
    void loadHelpText()
    measure()
    setOpenState(true)
  }
  // A short delay on closing lets the mouse cross the gap into the bubble.
  const closeSoon = () => {
    clearTimeout(closing.current)
    closing.current = setTimeout(shut, 200)
  }
  // Once the bubble is there its height is known: placed again, in case it is too long for where it went
  // (and again when “More” makes it wider and longer).
  useLayoutEffect(() => {
    if (open) measure()
  }, [open, whole, tips])
  useEffect(() => {
    if (!open) return
    window.addEventListener('scroll', measure, true)
    window.addEventListener('resize', measure)
    return () => {
      window.removeEventListener('scroll', measure, true)
      window.removeEventListener('resize', measure)
    }
  }, [open])
  // Escape closes the tip alone: a pop-up it is open in (Search, say) stays, with what was typed (A11Y-19).
  // A tip only hovered over closes too, but leaves the key to whatever else it was meant for.
  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (pinned) {
        e.preventDefault()
        e.stopPropagation()
      }
      // Focus inside the tip goes back to its “?”, so the keyboard keeps its place.
      const inside = !!ref.current?.contains(document.activeElement)
      setPinned(false)
      setOpen(false)
      if (inside) ref.current?.querySelector<HTMLElement>('.help-button')?.focus()
    }
    document.addEventListener('keydown', esc, true)
    return () => document.removeEventListener('keydown', esc, true)
  }, [open, pinned])
  useEffect(() => {
    if (!pinned) return
    const close = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) {
        setPinned(false)
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [pinned])
  useLayoutEffect(() => {
    if (ref.current) setByTitle(Boolean(keep || ref.current.closest(TITLE) || besideTitle(ref.current)))
  }, [keep, on])
  // The names round it follow what the screen says, so they are read again whenever it draws.
  const unname = useRef<() => void>(undefined)
  useEffect(() => {
    if (ref.current?.hidden === false) {
      unname.current = nameAround(ref.current)
      if (!words) tieToWord(ref.current)
    } else {
      unname.current?.()
      unname.current = undefined
    }
  })
  useEffect(() => () => unname.current?.(), [])
  // `words`: the tip's own words are its button (the sidebar's “How the menus work”), asked for rather
  // than popping up, so it works with Tips off too (FIRSTRUN-12).
  if (!on && !words) return null
  if (byTitle === false && !words) return <span ref={ref} className="help" data-topic={topic} hidden />
  const building = isGM && !!inWorld && buildingWorlds.has(resolveWorld(inWorld))
  // Written as a computer names things (“Toolbox › Files”); a phone calls the Toolbox More.
  const body = forDevice(text ?? (topic && tips ? ((!isGM && tips.PLAYER_HELP[topic]) || (building && tips.BUILDING_HELP[topic]) || tips.HELP[topic]) : '')) || '…'
  const [first, rest] = tipParts(body)
  return (
    <span
      ref={ref}
      // (tied: a plain “?” keeps to the word before it, see tieToWord)
      className={words ? 'help' : 'help tied'}
      data-topic={topic}
      data-tip={id}
      // (pinned open: a full-screen layer leaves Escape to it, LiveMapLayer in src/showing.tsx)
      data-pinned={pinned || undefined}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => !pinned && closeSoon()}
      // From the keyboard the “?” is one stop: focus alone doesn't open it (POLISH-2), Enter or Space
      // does (the click below), and then Tab reaches More and Hide all tips inside it. It closes on
      // Escape, or once focus leaves the tip altogether.
      onBlur={(e) => {
        const to = e.relatedTarget as Node | null
        if (e.currentTarget.contains(to)) return
        if (!pinned) closeSoon()
        else if (to) {
          setPinned(false)
          setOpen(false)
        }
      }}
    >
      <button
        type="button"
        className={words ? 'help-button help-words' : 'help-button'}
        aria-label={words ? undefined : 'What’s this?'}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setPinned(!pinned)
          setOpen(!pinned)
        }}
      >
        {words ?? '?'}
      </button>
      {open && (
        <span ref={bubble} role="tooltip" id={id} className={`help-bubble ${whole ? 'whole' : ''}`} style={place}>
          {drawn(whole ? body : first)}
          {/* More and Hide all tips share one line, so the short view is never the taller (WORDS-3). */}
          <span className="help-actions">
          {rest && !whole && (
            <button
              type="button"
              className="link help-more"
              aria-label="More of this tip"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                // Kept open (pinned) while it is read, as a click on the “?” would.
                setPinned(true)
                setOpen(true)
                setWhole(true)
                // More goes once pressed: the focus goes back to the “?”, the next Tab is Hide all tips.
                if (e.currentTarget === document.activeElement) requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('.help-button')?.focus())
              }}
            >
              More
            </button>
          )}
          <button
            type="button"
            className="link help-off"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              setHelpTips(false)
              // Said where they come back, with Undo (WORDS-9).
              toast(forDevice('Tips are hidden. The Tips switch in the top bar turns them on again.'), () => setHelpTips(true))
            }}
          >
            Hide all tips
          </button>
          </span>
        </span>
      )}
    </span>
  )
}

/** The Tips switch in the top bar: turns the "?" tips on and off everywhere, on this device. */
export function TipsSwitch() {
  const on = useHelpTips()
  return (
    <button
      type="button"
      className="ghost small tips-switch"
      role="switch"
      aria-checked={on}
      title={on ? 'Hide the ? tips' : 'Show the ? tips beside titles'}
      onClick={() => setHelpTips(!on)}
    >
      Tips <span className="tips-knob" aria-hidden="true" />
    </button>
  )
}

/** The switch for help tips (World settings and the home page). */
export function HelpTipsToggle() {
  const on = useHelpTips()
  return (
    <label className="row help-toggle">
      <input type="checkbox" checked={on} onChange={(e) => setHelpTips(e.target.checked)} />
      Show help tips (the little ? buttons)
    </label>
  )
}
