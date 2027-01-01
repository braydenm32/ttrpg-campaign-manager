/**
 * Keeps the screen from going dark by itself while something needs it on: recording a session, where
 * a phone laid on the table would lock and stop hearing (LAUNCH-17). It can't stop someone locking the
 * phone, so the record button says that too. The table screens ask for themselves (src/tvScreen.tsx,
 * src/masterScreen.tsx).
 */

interface Lock {
  release: () => Promise<void>
}
type WithWakeLock = Navigator & { wakeLock?: { request: (kind: 'screen') => Promise<Lock & EventTarget> } }

/** Asks for the screen to stay on, again each time the app comes back to the front (a browser lets go when it is hidden). Call what it gives back to stop. */
export function stayAwake(): () => void {
  let over = false
  let lock: Lock | undefined
  let asking = false
  const ask = () => {
    const wake = (navigator as WithWakeLock).wakeLock
    if (over || asking || lock || !wake || document.visibilityState !== 'visible') return
    asking = true
    wake
      .request('screen')
      .then(
        (l) => {
          if (over) return void l.release()
          lock = l
          l.addEventListener('release', () => {
            if (lock === l) lock = undefined
          })
        },
        // Not allowed just now (a low battery, say): asked again when the app next comes to the front.
        () => {},
      )
      .finally(() => (asking = false))
  }
  ask()
  document.addEventListener('visibilitychange', ask)
  return () => {
    over = true
    document.removeEventListener('visibilitychange', ask)
    void lock?.release()
    lock = undefined
  }
}

/** What the Android app gives its page to keep the screen on (MainActivity.kt). */
type Bridge = { keepOn: (on: boolean) => void }

/**
 * Android's web view has no way of its own to keep the screen on, so the app does it: the page's
 * ordinary wake lock is made to ask the app. One for all, so the table screens work too.
 */
export function nativeWakeLock() {
  const bridge = (window as unknown as { AtlasScreen?: Bridge }).AtlasScreen
  if (!bridge) return
  let held = 0
  const request = async () => {
    if (++held === 1) bridge.keepOn(true)
    let mine = true
    return Object.assign(new EventTarget(), {
      release: async () => {
        if (!mine) return
        mine = false
        if (--held === 0) bridge.keepOn(false)
      },
    })
  }
  Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true })
}
