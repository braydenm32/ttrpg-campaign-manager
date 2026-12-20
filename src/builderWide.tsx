import { useEffect, useState } from 'react'
import { SidebarSimple } from '@phosphor-icons/react'
import { Ico } from './icons'

/**
 * The map builder takes the whole window on a laptop (the owner's 17d): the app's sidebar folds away
 * while it is open, and one button in the builder's bar brings it back. Which one is the device's own
 * choice (localStorage), nothing kept in the world. A phone has no sidebar, so nothing changes there.
 */
const KEY = 'atlas.builderMenu'
const shownOnDevice = () => {
  try {
    return localStorage.getItem(KEY) === 'shown'
  } catch {
    return false
  }
}

export function BuilderMenuButton() {
  const [shown, setShown] = useState(shownOnDevice)
  useEffect(() => {
    const shell = document.querySelector('.app-shell')
    if (!shell || shown) return
    shell.classList.add('builder-wide')
    return () => shell.classList.remove('builder-wide')
  }, [shown])
  const flip = () => {
    const next = !shown
    setShown(next)
    try {
      if (next) localStorage.setItem(KEY, 'shown')
      else localStorage.removeItem(KEY)
    } catch {
      /* private mode: it holds while the builder stays open */
    }
  }
  return (
    <button type="button" className="builder-menu-toggle" aria-pressed={shown} onClick={flip} title={shown ? 'Fold the sidebar away, so the map gets the whole width' : 'Bring the sidebar back'}>
      <Ico as={SidebarSimple} /> {shown ? 'Hide the menu' : 'Show the menu'}
    </button>
  )
}
