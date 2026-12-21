import { lazy, Suspense, useState } from 'react'

/** The chooser and the kits' cards (src/kit/KitChooser.tsx): loaded when the button is pressed. */
const KitChooser = lazy(() => import('./KitChooser'))

/**
 * “Start from a kit” (the owner's 23b): beside New world on the front page and in the welcome. It opens
 * a small chooser (the three kits that come with the app, and a kit file someone made with “Make a kit
 * from this world”), makes the world, and opens its Desk with “Make it yours” waiting.
 */
export function StartFromKit({ className }: { className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className={className} onClick={() => setOpen(true)}>
        Start from a kit
      </button>
      {open && (
        <Suspense fallback={null}>
          <KitChooser onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  )
}
