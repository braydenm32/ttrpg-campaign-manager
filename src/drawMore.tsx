import { useEffect, useRef, useState, type ReactNode } from 'react'

/** How many cards a long list draws at first, and adds each time (SPEED-6). */
export const DRAW_STEP = 60

/**
 * A long list drawn in parts (SPEED-6): the first DRAW_STEP items, then more as the reader scrolls
 * near the end (and a button for each step and for the rest, for a keyboard, or to search the whole
 * list with the browser's own find). Counts and filters stay over the whole list: only drawing waits.
 * Give it a `key` that changes with the filter, so a new filter starts from the top again.
 */
export function DrawnInParts<T>({ items, className, children }: { items: T[]; className?: string; children: (item: T) => ReactNode }) {
  const [count, setCount] = useState(DRAW_STEP)
  const end = useRef<HTMLDivElement>(null)
  const left = items.length - count
  useEffect(() => {
    const el = end.current
    if (!el || left <= 0 || typeof IntersectionObserver === 'undefined') return
    // A screen or so before the end comes into view, the next part is drawn.
    const watch = new IntersectionObserver((seen) => seen.some((s) => s.isIntersecting) && setCount((c) => c + DRAW_STEP), { rootMargin: '0px 0px 1200px 0px' })
    watch.observe(el)
    return () => watch.disconnect()
  }, [left, count])
  return (
    <>
      <div className={className}>{items.slice(0, count).map(children)}</div>
      {left > 0 && (
        <div ref={end} className="row draw-more">
          <span className="muted small">
            {count} of {items.length} shown.
          </span>
          <button type="button" className="ghost small" onClick={() => setCount(count + DRAW_STEP)}>
            Show {Math.min(DRAW_STEP, left)} more
          </button>
          <button type="button" className="ghost small" onClick={() => setCount(items.length)}>
            Show all {items.length}
          </button>
        </div>
      )}
    </>
  )
}
