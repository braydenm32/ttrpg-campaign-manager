import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router-dom'
import { lookColour, lookInWorld, lookOfWorld, LOOKS, readChoice, tabIcon, wornLook, type DeviceAsks, type Look, type LookChoice } from './looks'
import { resolveWorld, worldInAddress } from './paths'
import { lookOfWorldId, onWorldLooks, worldLooksRead } from './worldLooks'
import type { World } from './db'

/**
 * The look worn: the device's own (one of src/looks.ts, or whichever suits the device's own settings), or,
 * inside a world whose GM gave it a look, the world's, unless this device keeps its own everywhere or wears
 * High contrast (lookInWorld). Both choices are per device and live in localStorage, like the help-tips
 * switch; they aren't synced or put in backups. The picker is src/lookPicker.tsx.
 */
const KEY = 'theme'
const WORLDS_KEY = 'theme.worlds'
const listeners = new Set<() => void>()
const LIGHT = '(prefers-color-scheme: light)'
const MORE = '(prefers-contrast: more)'
// (Windows' contrast themes)
const FORCED = '(forced-colors: active)'
const asks = (query: string) => window.matchMedia(query).matches
const device = (): DeviceAsks => ({ light: asks(LIGHT), contrast: asks(MORE) || asks(FORCED) })
/** Only listened to, never read: in Chrome, reading one just as its answer changes swallows the news of the change. */
const heard = [LIGHT, MORE, FORCED].map((query) => window.matchMedia(query))

/** Choices a private window refused to store: they last until the page is closed. */
const unsaved = new Map<string, string>()
function stored(key: string) {
  try {
    return unsaved.get(key) ?? localStorage.getItem(key)
  } catch {
    return unsaved.get(key) ?? null
  }
}
function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
    unsaved.delete(key)
  } catch {
    unsaved.set(key, value)
  }
  applyTheme()
  listeners.forEach((l) => l())
}

const read = (): LookChoice => readChoice(stored(KEY))
const readUseWorlds = () => stored(WORLDS_KEY) !== 'off'
const ownLook = (): Look => wornLook(read(), device())

/** The phone's status bar takes the colour of what is under it: the world's top bar, or the page where there is none (FRAME-45). */
function paintStatusBar(sure = false) {
  const framed = document.querySelector('.app-shell')
  // (at a world's address look.js has painted it already: until the frame is drawn, only the one who is sure says there is none)
  if (!framed && !sure && worldInAddress()) return
  const colour = lookColour(framed ? '--chrome' : '--bg')
  if (colour) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colour)
}

/** Writes the look's real name on <html>, also for “match this device”, so the styles hold one block for each look. public/look.js does the same before the app has loaded: change the two together. */
export function applyTheme() {
  const page = document.documentElement
  const at = worldInAddress()
  // Until the worlds have been read, look.js knows best what a world's address wears: its answer stays.
  if (at && !worldLooksRead() && LOOKS.some((l) => l.id === page.dataset.theme)) return
  const look = lookInWorld(ownLook(), at ? lookOfWorldId(resolveWorld(at)) : undefined, readUseWorlds())
  const other = page.dataset.theme !== look
  if (other) page.dataset.theme = look
  document.querySelector('link[rel="icon"]')?.setAttribute('href', tabIcon(look))
  paintStatusBar(other)
}

export const setTheme = (choice: LookChoice) => store(KEY, choice)
export const setUseWorldLooks = (on: boolean) => store(WORLDS_KEY, on ? 'on' : 'off')

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

/** What this device chose, what that comes to, and what is worn in this world: kept up to date for the pickers and the note. */
export function useLook(world: Pick<World, 'look'> | null | undefined) {
  const choice = useSyncExternalStore(subscribe, read)
  const useWorlds = useSyncExternalStore(subscribe, readUseWorlds)
  const own = useSyncExternalStore(subscribe, ownLook)
  const wantsContrast = useSyncExternalStore(subscribe, () => device().contrast)
  const given = lookOfWorld(world)
  return { choice, useWorlds, own, wantsContrast, given, worn: lookInWorld(own, given, useWorlds) }
}

/** Follows the device when it switches between light and dark or asks for more contrast, and the worlds as their looks are read or changed (here, in another tab, or by sync). */
export function watchSystemTheme() {
  applyTheme()
  const again = () => {
    applyTheme()
    listeners.forEach((l) => l())
  }
  for (const m of heard) m.addEventListener('change', again)
  onWorldLooks(applyTheme)
  // A look picked in another tab is worn in this one too: a table screen on the television has no picker of its own to press.
  window.addEventListener('storage', (e) => (e.key === null || e.key === KEY || e.key === WORLDS_KEY) && again())
}

/** Puts the right look on between the front page and a world, before the new screen is painted, and keeps the status bar's colour with it. */
export function LookOfThePlace() {
  const { pathname } = useLocation()
  useLayoutEffect(applyTheme, [pathname])
  useEffect(() => {
    // (a world's frame is drawn a moment after its address is there)
    paintStatusBar()
    const t = setTimeout(paintStatusBar, 600, true)
    return () => clearTimeout(t)
  }, [pathname])
  return null
}
