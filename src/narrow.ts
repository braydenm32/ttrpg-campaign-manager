import { useSyncExternalStore } from 'react'

// A phone, by the width the app's own phone layout starts at (for the map's tools, src/mapPhoneTools.tsx, and its live line, src/showing.tsx).
// A phone on its side may be wider than that, and is still a phone (6.3a, src/mapSideways.css): a low window under a finger.
const NARROW = '(max-width: 800px), (max-height: 500px) and (max-width: 960px) and (pointer: coarse)'
function onNarrow(change: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const q = window.matchMedia(NARROW)
  q.addEventListener('change', change)
  return () => q.removeEventListener('change', change)
}
const narrowNow = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(NARROW).matches

/** True on a phone (the app's phone layout, 800 px wide or less, or a phone on its side), and follows a turn of the phone or a resize. */
export function useNarrow() {
  return useSyncExternalStore(onNarrow, narrowNow, () => false)
}
