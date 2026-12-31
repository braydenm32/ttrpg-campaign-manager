import { useLayoutEffect, useRef } from 'react'
import { TypeIcon } from './icons'
import type { findLinkPages } from './linkPages'

/** Where the caret is, in the window. */
export interface CaretSpot {
  left: number
  top: number
  bottom: number
}

/**
 * The pages offered while “@Bro” or “[[Bro” is typed, just under the word being typed, or just above it
 * when there is no room below (the end of the window, or a phone's keyboard). Both text editors use it
 * (PAGES-46). The keys stay in the text: the editor moves the lit line.
 */
export function LinkSuggestions({ id, hits, active, onPick, caret }: { id: string; hits: ReturnType<typeof findLinkPages>; active: number; onPick: (name: string) => void; caret: () => CaretSpot | null }) {
  const box = useRef<HTMLDivElement>(null)
  const lit = Math.min(active, hits.length - 1)
  // Placed again at every draw (each letter moves the caret) and whenever anything scrolls or the keyboard opens.
  useLayoutEffect(() => {
    const place = () => {
      const el = box.current
      const home = el?.offsetParent
      const at = caret()
      if (!el || !home || !at) return
      const frame = home.getBoundingClientRect()
      const seen = window.visualViewport
      const top = seen?.offsetTop ?? 0
      // What is fixed along the bottom of the window (the editor's Save bar, a phone's tabs) covers that much of it.
      const covered = Math.max(0, ...[...document.querySelectorAll('.editor-bar, .bottom-bar')].map((x) => window.innerHeight - x.getBoundingClientRect().top).filter((h) => h > 0 && h < 200))
      const end = Math.min(top + (seen?.height ?? window.innerHeight), window.innerHeight - covered)
      const tall = el.offsetHeight
      const above = at.bottom + 6 + tall > end && at.top - 6 - tall > top
      el.style.top = `${(above ? at.top - 6 - tall : at.bottom + 6) - frame.top - home.clientTop}px`
      el.style.left = `${Math.max(0, Math.min(at.left - frame.left, frame.width - el.offsetWidth))}px`
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    window.visualViewport?.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
      window.visualViewport?.removeEventListener('resize', place)
    }
  })
  return (
    <div ref={box} className="name-suggestions page-suggestions" role="listbox" id={id} aria-label="Link to a page">
      {hits.map((p, i) => (
        <button key={p.id} id={`${id}-${i}`} type="button" role="option" aria-selected={i === lit} className={i === lit ? 'on' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(p.link)}>
          <TypeIcon type={p.type} /> <span className="page-suggestion-name">{p.name}</span>
          {/* Found by another name: say which. */}
          {p.alias && <span className="muted"> ({p.alias})</span>}
        </button>
      ))}
      <span className="small muted page-suggestions-keys">↑↓ to choose, Enter to link, Esc to close</span>
    </div>
  )
}

/** Where a letter of a plain text box stands in the window: the box can't say, so a copy of it is measured. */
export function spotInBox(box: HTMLTextAreaElement, at: number): CaretSpot {
  const style = getComputedStyle(box)
  const copy = document.createElement('div')
  for (const p of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'wordSpacing', 'textTransform', 'tabSize', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'] as const) copy.style[p] = style[p]
  Object.assign(copy.style, { position: 'fixed', left: '0', top: '0', visibility: 'hidden', boxSizing: 'border-box', width: `${box.clientWidth + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth)}px`, borderStyle: 'solid', whiteSpace: 'pre-wrap', overflowWrap: 'break-word' })
  copy.textContent = box.value.slice(0, at)
  const mark = copy.appendChild(document.createElement('span'))
  // (the rest of the word goes with it, so it wraps where the box wraps it)
  mark.textContent = box.value.slice(at).match(/^\S*/)![0] || '.'
  document.body.append(copy)
  const spot = mark.getClientRects()[0] ?? mark.getBoundingClientRect()
  const frame = box.getBoundingClientRect()
  const out = { left: frame.left + spot.left - box.scrollLeft, top: frame.top + spot.top - box.scrollTop, bottom: frame.top + spot.bottom - box.scrollTop }
  copy.remove()
  return out
}
