import { useState } from 'react'

/**
 * Words for a screen reader when something on the screen changes by itself or far from where the
 * focus is: whose turn it is, a roll, what the GM just showed (A11Y-6). Nothing is said for what was
 * there when the screen opened. `at` tells two changes with the same words apart (two rolls of 5).
 */
export function Said({ text, at = text }: { text: string; at?: string }) {
  const [opened] = useState(at)
  return (
    <span className="sr-only" role="status">
      {at !== opened && text && <span key={at}>{text}</span>}
    </span>
  )
}
