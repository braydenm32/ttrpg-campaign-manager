import { lazy, Suspense, useEffect, useState } from 'react'
import { ErrorBoundary } from './ErrorBoundary'
import { readLecternKeys } from './deviceChoices'
import { questionMarkKept, SHOW_SHORTCUTS } from './shortcuts'

const ShortcutsSheet = lazy(() => import('./shortcutsSheet'))
const inABox = (el: Element | null) => !!el?.closest?.('input:not([type="checkbox"], [type="radio"]), textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"]')

/** Opens the list of shortcuts on “?” or when asked to (src/shortcuts.ts). Drawn once, in the world's frame. */
export function ShortcutsHost() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented) return
      // (a key of one letter: switched off with the Lectern's)
      if (questionMarkKept() || !readLecternKeys() || inABox(e.target as Element | null)) return
      e.preventDefault()
      setOpen(true)
    }
    const show = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener(SHOW_SHORTCUTS, show)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener(SHOW_SHORTCUTS, show)
    }
  }, [])
  if (!open) return null
  return (
    <ErrorBoundary quiet fallback={null}>
      <Suspense fallback={null}>
        <ShortcutsSheet onClose={() => setOpen(false)} />
      </Suspense>
    </ErrorBoundary>
  )
}
