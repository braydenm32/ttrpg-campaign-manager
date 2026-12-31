import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { Entity } from './db'
import { dropChapter } from './storyActions'

/**
 * Chapters dragged into order (HISTORY-32). A mouse takes a chapter by any part of its row; a finger by
 * the grip at its side, so the list still scrolls under it. A line shows where it lands, Escape lets it
 * go where it was, and the move has an Undo. The way without a drag is Move earlier and Move later in the
 * chapter's own ⋯ menu.
 */
export function useChapterDrag(story: Entity, book: Entity[], titleOf: (c: Entity) => string) {
  const hold = useRef<{ id: string; pointer: number; y: number; moved: boolean }>(undefined)
  const [carried, setCarried] = useState<{ id: string; before?: string }>()
  const justDropped = useRef(false)
  const stop = () => {
    hold.current = undefined
    setCarried(undefined)
  }
  useEffect(() => {
    if (!carried) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      justDropped.current = true
      stop()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [carried])
  const list = {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      justDropped.current = false
      const on = e.target as HTMLElement
      const id = on.closest<HTMLElement>('[data-chapter]')?.dataset.chapter
      if (!id || book.length < 2 || e.button !== 0 || (e.pointerType !== 'mouse' && !on.closest('[data-chapter-grip]'))) return
      hold.current = { id, pointer: e.pointerId, y: e.clientY, moved: false }
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      const h = hold.current
      if (!h || h.pointer !== e.pointerId) return
      // (the button came up somewhere it couldn't be heard)
      if (e.buttons === 0) return stop()
      if (!h.moved && Math.abs(e.clientY - h.y) < 6) return
      const el = e.currentTarget
      if (!h.moved) {
        h.moved = true
        try {
          el.setPointerCapture(e.pointerId)
        } catch {
          /* it's gone */
        }
      }
      // A long list moves on under the pointer near its top and foot.
      const box = el.closest<HTMLElement>('.story-chapters')
      const edge = box?.getBoundingClientRect()
      if (box && edge && box.scrollHeight > box.clientHeight) box.scrollTop += e.clientY < edge.top + 40 ? -12 : e.clientY > edge.bottom - 40 ? 12 : 0
      const rows = [...el.querySelectorAll<HTMLElement>('[data-chapter]')]
      const before = rows.find((r) => {
        const at = r.getBoundingClientRect()
        return e.clientY < at.top + at.height / 2
      })?.dataset.chapter
      setCarried((was) => (was?.id === h.id && was.before === before ? was : { id: h.id, before }))
    },
    onPointerUp: () => {
      const h = hold.current
      const to = carried
      stop()
      if (!h?.moved || !to) return
      justDropped.current = true
      const c = book.find((x) => x.id === h.id)
      // (dropped right before the one that follows it already: where it was)
      if (c && to.before !== h.id && book[book.indexOf(c) + 1]?.id !== to.before) void dropChapter(story, c.id, to.before, titleOf(c))
    },
    onPointerCancel: stop,
    // The drag isn't a press on the chapter it carried.
    onClickCapture: (e: { stopPropagation: () => void; preventDefault: () => void }) => {
      if (!justDropped.current) return
      justDropped.current = false
      e.stopPropagation()
      e.preventDefault()
    },
  }
  const last = book.at(-1)?.id
  const row = (c: Entity, also: string) => ({
    'data-chapter': c.storyAside ? undefined : c.id,
    className: [also, carried?.id === c.id ? 'carried' : '', carried && carried.before === c.id ? 'drop-before' : '', carried && carried.before === undefined && last === c.id ? 'drop-after' : ''].filter(Boolean).join(' ') || undefined,
  })
  return { list, row, id: carried?.id }
}
