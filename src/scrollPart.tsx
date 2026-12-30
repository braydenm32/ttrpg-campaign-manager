import { useEffect, useRef, useState, type ReactNode } from 'react'

/**
 * A part of a window that scrolls inside it and says so: its foot fades while there is more under it
 * (`more-below`), and it is a stop for Tab while it can be scrolled, so the arrow keys work it too.
 * `words`, for a long text (src/revealWords.tsx): a plain line under it with the count, only while the
 * text is taller than its window. On a Mac or a phone no scroll bar shows, so a clean cut read as the end.
 */
export function ScrollPart({ className, label, words, children }: { className: string; label?: string; words?: boolean; children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [tall, setTall] = useState(false)
  const [below, setBelow] = useState(false)
  const [count, setCount] = useState(0)
  const look = () => {
    const el = outer.current
    if (!el) return
    setTall(el.scrollHeight > el.clientHeight + 2)
    setBelow(el.scrollHeight - el.clientHeight - el.scrollTop > 4)
  }
  useEffect(() => {
    const sizes = new ResizeObserver(() => {
      look()
      if (words) setCount((inner.current?.innerText ?? '').split(/\s+/).filter(Boolean).length)
    })
    // (the words inside may come a moment later, or be folded away)
    for (const el of [outer.current, inner.current]) if (el) sizes.observe(el)
    return () => sizes.disconnect()
  }, [words])
  return (
    <>
      <div ref={outer} className={`${className}${below ? ' more-below' : ''}`} onScroll={look} tabIndex={tall ? 0 : undefined} role={label ? 'group' : undefined} aria-label={label}>
        <div ref={inner}>{children}</div>
      </div>
      {words && tall && <p className="goes-count small muted">{count.toLocaleString()} words in all. Scroll to read them.</p>}
    </>
  )
}
