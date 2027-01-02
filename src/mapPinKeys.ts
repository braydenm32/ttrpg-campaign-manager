import { useEffect, useRef, type KeyboardEvent, type RefObject } from 'react'
import type L from 'leaflet'

/** On the element of a pin or a token: its id, so the arrow keys know what the focus is on (src/mapMove.tsx). */
export const MOVES = 'data-moves'

/**
 * Pins, towns and regions from the keyboard (A11Y-1): each is a button by its own name, Enter or Space
 * opens it as a click does, and the focus goes into the card beside the map. Escape there closes the card,
 * and closing it any way gives the focus back to the pin it was opened from. (Doors do the same for
 * themselves: src/mapDoorsLayer.tsx.)
 */
export function usePinKeys({ selectedId, card, onClose }: { selectedId: string | null; card: RefObject<HTMLElement | null>; onClose: () => void }) {
  const layers = useRef(new Map<string, { layer: L.Layer; name: string; about?: string }>())
  // The pin whose card the keyboard opened: the focus goes back to it.
  const from = useRef<string>(undefined)
  const elementOf = (id: string) => (layers.current.get(id)?.layer as L.Marker | L.Path | undefined)?.getElement?.() as HTMLElement | SVGElement | undefined

  useEffect(() => {
    if (selectedId && from.current === selectedId) card.current?.focus()
    else if (from.current) {
      if (!selectedId) elementOf(from.current)?.focus()
      from.current = undefined
    }
  }, [selectedId, card])

  const nameIt = (id: string) => {
    const el = elementOf(id)
    if (!el) return
    el.setAttribute('role', 'button')
    el.setAttribute('tabindex', '0')
    el.setAttribute(MOVES, id)
    const { name, about } = layers.current.get(id)!
    el.setAttribute('aria-label', name)
    if (about) el.setAttribute('aria-description', about)
    else el.removeAttribute('aria-description')
  }

  return {
    /** What a pin's own layer listens to, on top of its click: `open` shows its card; with another tool in hand, `press`. `about`: said after its name (“GM only”). */
    keys: (id: string, name: string, { open, press, about }: { open?: () => void; press: (ev: L.LeafletEvent) => void; about?: string }): L.LeafletEventHandlerFnMap => {
      const kept = layers.current.get(id)
      if (kept && (kept.name !== name || kept.about !== about)) {
        kept.name = name
        kept.about = about
        nameIt(id)
      }
      return {
        add: (e) => {
          layers.current.set(id, { layer: e.target as L.Layer, name, about })
          nameIt(id)
        },
        keydown: (e) => {
          const k = (e as L.LeafletKeyboardEvent).originalEvent
          if (k.key !== 'Enter' && k.key !== ' ') return
          k.preventDefault()
          k.stopPropagation()
          if (k.repeat) return
          if (!open) return press(e)
          from.current = id
          // (open already: straight into its card)
          if (selectedId === id) card.current?.focus()
          else open()
        },
      }
    },
    /** Escape in the card closes it, but not from a box being typed in or something open over it. */
    onCardKey: (e: KeyboardEvent<HTMLElement>) => {
      if (e.key !== 'Escape' || e.defaultPrevented || !selectedId) return
      const at = e.target as HTMLElement
      if (!e.currentTarget.contains(at) || at.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [aria-expanded="true"]')) return
      onClose()
    },
  }
}
