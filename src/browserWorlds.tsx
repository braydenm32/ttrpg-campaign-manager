import { useState } from 'react'
import { inApp } from './saveFile'

/**
 * Said once on the front page of the desktop and phone apps (DATASAFE-12): the app and a browser keep
 * worlds apart, even on one computer, so a world made at wardedatlas.com isn't here until sync or a
 * backup file brings it. Gone for good once read ("Got it", kept on this device).
 */

const KEY = 'atlas.browserWorldsNote'

export function BrowserWorldsNote() {
  const [read, setRead] = useState(() => {
    try {
      return localStorage.getItem(KEY) === '1'
    } catch {
      return false
    }
  })
  if (read || !inApp()) return null
  return (
    <aside className="notice small browser-worlds" aria-label="Worlds made in a browser">
      <p>
        <strong>Made a world in your browser?</strong> It stays there: this app keeps worlds of its own. To bring one here, turn on sync for it in the
        browser and sign in here, or download its backup there and press “Import backup…” below.
      </p>
      <button
        type="button"
        className="small"
        onClick={() => {
          try {
            localStorage.setItem(KEY, '1')
          } catch {
            // Not remembered: it is said again next time.
          }
          setRead(true)
        }}
      >
        Got it
      </button>
    </aside>
  )
}
