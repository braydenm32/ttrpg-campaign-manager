import type { ReactNode } from 'react'
import './mapDraw.css'

/** A strip over the top of the drawing while something is under way in the map builder: what it is, and the buttons for it. (A phone's own options sheet can be folded away; this can't.) */
export function DrawBar({ label, words, children }: { label: string; words: ReactNode; children: ReactNode }) {
  return (
    <div className="draw-bar" role="group" aria-label={label}>
      <span className="draw-bar-words" aria-live="polite">
        {words}
      </span>
      <span className="draw-bar-acts">{children}</span>
    </div>
  )
}
