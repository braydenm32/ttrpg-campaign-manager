import { useEffect, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router-dom'
import { LOOKS, lookColour, readChoice, tabIcon, wornLook, type LookChoice } from './looks'

/**
 * The look worn on this device: one of src/looks.ts, or whichever suits the device's own light or dark
 * setting. The choice is per device and lives in localStorage, like the help-tips switch; it isn't
 * synced or put in backups.
 */
const KEY = 'theme'
const listeners = new Set<() => void>()
const deviceLight = window.matchMedia('(prefers-color-scheme: light)')

function read(): LookChoice {
  try {
    return readChoice(localStorage.getItem(KEY))
  } catch {
    return 'candlelit'
  }
}

/** The phone's status bar takes the colour of what is under it: the world's top bar, or the page where there is none (FRAME-45). */
function paintStatusBar() {
  const colour = lookColour(document.querySelector('.app-shell') ? '--chrome' : '--bg')
  if (colour) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colour)
}

/** Writes the look's real name on <html>, also for “match this device”, so the styles hold one block for each look. public/look.js does the same before the app has loaded: change the two together. */
export function applyTheme(choice = read()) {
  const look = wornLook(choice, deviceLight.matches)
  document.documentElement.dataset.theme = look
  document.querySelector('link[rel="icon"]')?.setAttribute('href', tabIcon(look))
  paintStatusBar()
}

export function setTheme(choice: LookChoice) {
  try {
    localStorage.setItem(KEY, choice)
  } catch {
    // Private windows can refuse storage; the choice then lasts until the page is closed.
  }
  applyTheme(choice)
  listeners.forEach((l) => l())
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** The looks as small cards, each wearing its own colours: a page with a bar beside it, a heading, a line of words and a button. */
export function ThemePicker() {
  const choice = useSyncExternalStore(subscribe, read)
  const options: { id: LookChoice; name: string; line: string }[] = [{ id: 'system', name: 'Match this device', line: 'Light or dark, as your device is' }, ...LOOKS]
  return (
    <div className="theme-picker">
      <span className="label" id="look-label">Look</span>
      <div className="look-cards" role="radiogroup" aria-labelledby="look-label">
        {options.map(({ id, name, line }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={choice === id}
            tabIndex={choice === id ? 0 : -1}
            className={choice === id ? 'look-card on' : 'look-card'}
            onClick={() => setTheme(id)}
            onKeyDown={(e) => {
              // A radio group is one Tab stop; the arrow keys move the choice.
              const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
              if (!step) return
              e.preventDefault()
              const at = options.findIndex((x) => x.id === id)
              const next = (at + step + options.length) % options.length
              setTheme(options[next].id)
              ;(e.currentTarget.parentElement?.querySelectorAll('button')[next] as HTMLElement | undefined)?.focus()
            }}
          >
            <span className="look-samples" aria-hidden="true">
              {(id === 'system' ? LOOKS.filter((l) => l.id === wornLook('system', true) || l.id === wornLook('system', false)).map((l) => l.id) : [id]).map((look) => (
                <span key={look} className="look-sample" data-theme={look}>
                  <span className="look-sample-bar" />
                  <span className="look-sample-page">
                    <b />
                    <i />
                    <i />
                    <em />
                  </span>
                </span>
              ))}
            </span>
            <span className="look-name">{name}</span>
            <span className="look-line muted">{line}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

/** Follows the device when it switches between light and dark. */
export function watchSystemTheme() {
  applyTheme()
  deviceLight.addEventListener('change', () => applyTheme())
}

/** Keeps the status bar's colour right between the front page and a world. */
export function StatusBarColour() {
  const { pathname } = useLocation()
  useEffect(() => {
    paintStatusBar()
    // (a world's frame is drawn a moment after its address is there)
    const t = setTimeout(paintStatusBar, 600)
    return () => clearTimeout(t)
  }, [pathname])
  return null
}
