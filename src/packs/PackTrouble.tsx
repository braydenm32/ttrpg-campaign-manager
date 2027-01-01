import { useEffect, useState, useSyncExternalStore } from 'react'
import { loadBuiltinPack, packFetch } from './builtin'

/**
 * Said in the map builder when the Warded Atlas pack's list, or its pictures, can't be fetched
 * (LAUNCH-6): offline, or its address doesn't answer. Without it the builder showed no pieces, or
 * empty tiles, as if there were none. `list`: the list itself has never reached this device. `again`:
 * asks for more once the list is asked for (the previews on the screen).
 */
export function PackTrouble({ list, instead, again }: { list?: boolean; instead?: string; again?: () => Promise<unknown> }) {
  const failed = useSyncExternalStore(packFetch.subscribe, packFetch.failed)
  const online = useOnline()
  const [trying, setTrying] = useState(false)
  if (!failed) return null
  const tryAgain = async () => {
    setTrying(true)
    await loadBuiltinPack(true).catch(() => false)
    await again?.()
    setTrying(false)
  }
  return (
    <div className="notice small pack-trouble" role="status">
      <p>
        {list ? 'The Warded Atlas pack’s map pieces couldn’t be fetched.' : 'The pictures of these map pieces couldn’t be fetched.'}{' '}
        {online
          ? 'You’re online, but the place they’re kept didn’t answer. Nothing is wrong with your map.'
          : 'You’re offline: they come when you’re back online.'}
        {instead && ` ${instead}`}
      </p>
      <button type="button" className="small" disabled={trying} onClick={() => void tryAgain()}>
        {trying ? 'Trying…' : 'Try again'}
      </button>
    </div>
  )
}

/** Whether the device says it is online; coming back online asks for the pack again. */
function useOnline() {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine)
  useEffect(() => {
    const on = () => {
      setOnline(true)
      void loadBuiltinPack(true).catch(() => {})
    }
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}
