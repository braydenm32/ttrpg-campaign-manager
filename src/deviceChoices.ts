import { useSyncExternalStore } from 'react'

/**
 * What makes the app easier to read and use, chosen for this device and kept only here (question 25;
 * docs/notes/keyboard-and-labels.md): how big the words are, notes that stay until they are closed, and
 * the Lectern's single-letter keys, and whether flames on maps flicker. They aren't synced or put in backups, like the look (src/theme.tsx).
 * Where they are picked: src/easierToUse.tsx.
 */
export type TextSize = 'normal' | 'large' | 'larger'
export const TEXT_SIZES: { id: TextSize; name: string }[] = [
  { id: 'normal', name: 'Normal' },
  { id: 'large', name: 'Large' },
  { id: 'larger', name: 'Larger' },
]

// (public/look.js reads the first one too, so the words never jump as the app opens)
const TEXT = 'text.size'
const STAY = 'notes.stay'
const KEYS = 'lectern.keys'
const FLAMES = 'maps.flicker'

const listeners = new Set<() => void>()
/** Choices a private window refused to store: they last until the page is closed. */
const unsaved = new Map<string, string>()
function stored(key: string) {
  if (unsaved.has(key)) return unsaved.get(key)!
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
    unsaved.delete(key)
  } catch {
    unsaved.set(key, value)
  }
  changed()
}
function changed() {
  applyTextSize()
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

export const readTextSize = (): TextSize => TEXT_SIZES.find((s) => s.id === stored(TEXT))?.id ?? 'normal'
export const setTextSize = (size: TextSize) => store(TEXT, size)
export const useTextSize = () => useSyncExternalStore(subscribe, readTextSize)

/** Writes the size on <html>; the one rule that uses it is at the head of src/index.css. */
export function applyTextSize() {
  const page = document.documentElement
  const size = readTextSize()
  if (size === (page.dataset.text ?? 'normal')) return
  if (size === 'normal') delete page.dataset.text
  else page.dataset.text = size
  // What measured its words (the menu's fold, a box as tall as its text) measures them again.
  window.dispatchEvent(new Event('resize'))
}

export const readNotesStay = () => stored(STAY) === 'on'
export const setNotesStay = (on: boolean) => store(STAY, on ? 'on' : 'off')
export const useNotesStay = () => useSyncExternalStore(subscribe, readNotesStay)

export const readLecternKeys = () => stored(KEYS) !== 'off'
export const setLecternKeys = (on: boolean) => store(KEYS, on ? 'on' : 'off')
export const useLecternKeys = () => useSyncExternalStore(subscribe, readLecternKeys)

/** Whether lights that flicker do so on this device (src/flames.tsx): on unless switched off. Its switch is beside the tick, in What players see. */
export const readFlames = () => stored(FLAMES) !== 'off'
export const setFlames = (on: boolean) => store(FLAMES, on ? 'on' : 'off')
export const useFlames = () => useSyncExternalStore(subscribe, readFlames)

const STILL = '(prefers-reduced-motion: reduce)'
const asksStill = () => window.matchMedia(STILL).matches
/** Whether the device asks for less motion, as it stands now. (The query listened to is never the one read: see src/theme.tsx.) */
export const useStill = () =>
  useSyncExternalStore((l) => {
    const heard = window.matchMedia(STILL)
    heard.addEventListener('change', l)
    return () => heard.removeEventListener('change', l)
  }, asksStill)

/** Called once as the app starts: a size picked in another tab is worn in this one too. */
export function watchDeviceChoices() {
  applyTextSize()
  window.addEventListener('storage', (e) => (e.key === null || e.key === TEXT || e.key === STAY || e.key === KEYS || e.key === FLAMES) && changed())
}
