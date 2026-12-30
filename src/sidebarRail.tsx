import { useEffect, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import { CaretDown, CaretRight, SidebarSimple } from '@phosphor-icons/react'
import { Help, useTips } from './help'
import { Ico } from './icons'

/**
 * Two parts of the laptop's sidebar (the owner's 7 and 8, December 2026).
 *
 * The kept part (7, “B but foldable”): starred tools, the GM's bookmarks and “How the menus work” sit
 * fixed above the sidebar's foot, always in view, never cut off at the bottom of the list that
 * scrolls. One arrow folds the part to one line, remembered on this device (localStorage
 * `sidebar.keptFolded`), and on a short window it scrolls inside itself, kept to a share of the
 * sidebar (CSS), so the areas above still show.
 *
 * The rail (8a): between 801 and 1,100 px wide the sidebar folds to its icons, each with its name as
 * a tip and as what a screen reader says, and one button at its top opens it to full width over the
 * page and closes it again (Escape, a click outside it or going somewhere close it too). Under 801 px
 * the phone's bar is as it was; above 1,100 px nothing changes.
 */

/** The widths at which the sidebar is a rail of icons (the same as the CSS at the end of index.css). */
export const RAIL_QUERY = '(min-width: 801px) and (max-width: 1100px)'

const railMedia = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(RAIL_QUERY) : undefined)

/** Whether the window is as wide as a rail. */
export function useRail() {
  return useSyncExternalStore(
    (fn) => {
      const m = railMedia()
      m?.addEventListener('change', fn)
      return () => m?.removeEventListener('change', fn)
    },
    () => !!railMedia()?.matches,
  )
}

/**
 * The rail's open state: open over the page until the button is pressed again, Escape, a click or a
 * tap outside the sidebar, or a move to another screen (`here`). Escape gives the keyboard back to
 * the button.
 */
export function useRailOpen(rail: boolean, side: RefObject<HTMLElement | null>, here: string) {
  const [open, setOpen] = useState<{ at: string }>()
  const isOpen = rail && open?.at === here
  useEffect(() => {
    if (!isOpen) return
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      // A menu or box open inside the sidebar closes first (its own Escape).
      if (side.current?.querySelector('.menu')) return
      setOpen(undefined)
      side.current?.querySelector<HTMLElement>('.rail-toggle')?.focus()
    }
    const down = (e: PointerEvent) => {
      if (side.current && !side.current.contains(e.target as Node)) setOpen(undefined)
    }
    window.addEventListener('keydown', key)
    document.addEventListener('pointerdown', down)
    return () => {
      window.removeEventListener('keydown', key)
      document.removeEventListener('pointerdown', down)
    }
  }, [isOpen, side])
  return { open: isOpen, toggle: () => setOpen(isOpen ? undefined : { at: here }) }
}

/** The rail's one button: open the sidebar to full width over the page, or close it. */
export function RailToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { HELP } = useTips()
  const label = open ? 'Close the menu' : 'Open the menu'
  return (
    <button type="button" className="rail-toggle ghost" aria-expanded={open} aria-label={label} title={HELP.sidebarRail ? `${label}. ${HELP.sidebarRail}` : label} onClick={onToggle}>
      <Ico as={SidebarSimple} size="1.25em" /> <span className="side-label">{open ? 'Close the menu' : 'Menu'}</span>
    </button>
  )
}

/**
 * A star or bookmark taken off its line with the keyboard: the focus goes to the line after it (or
 * before it, or the part's own fold button), so the keyboard keeps its place (FRAME-29). A click with
 * the mouse moves nothing. Called before the line goes.
 */
export function keepPlaceInList(e: { detail: number; currentTarget: HTMLElement }) {
  if (e.detail) return
  const line = e.currentTarget.closest('.sidebar-line')
  const near = [line?.nextElementSibling, line?.previousElementSibling].find((x) => x?.matches('.sidebar-line'))
  const to = near?.querySelector<HTMLElement>('.sidebar-line-off') ?? line?.closest('.sidebar-kept')?.querySelector<HTMLElement>('.sidebar-kept-fold')
  to?.focus()
}

const KEPT_KEY = 'sidebar.keptFolded'
const keptStore = (() => {
  const read = () => {
    try {
      return localStorage.getItem(KEPT_KEY) === '1'
    } catch {
      return false
    }
  }
  let now = read()
  const subs = new Set<() => void>()
  return {
    get: () => now,
    subscribe: (fn: () => void) => (subs.add(fn), () => void subs.delete(fn)),
    toggle: () => {
      now = !now
      try {
        if (now) localStorage.setItem(KEPT_KEY, '1')
        else localStorage.removeItem(KEPT_KEY)
      } catch {
        /* private mode: folding lasts until reload */
      }
      subs.forEach((f) => f())
    },
  }
})()

/** Starred tools, bookmarks and the menus' tip, fixed above the foot, folded to one line by its arrow. */
export function SidebarKept({ children }: { children: ReactNode }) {
  const folded = useSyncExternalStore(keptStore.subscribe, keptStore.get)
  return (
    <section className="sidebar-kept" data-folded={folded || undefined} aria-label="Starred tools and bookmarks">
      <div className="sidebar-kept-head">
        <button type="button" className="sidebar-kept-fold" aria-expanded={!folded} onClick={keptStore.toggle} title={folded ? 'Show your starred tools and bookmarks' : 'Fold your starred tools and bookmarks to this one line'}>
          <Ico as={folded ? CaretRight : CaretDown} size=".9em" /> <span>Starred and bookmarks</span>
        </button>
        <Help topic="sidebarKept" keep />
      </div>
      {!folded && <div className="sidebar-kept-body">{children}</div>}
    </section>
  )
}
