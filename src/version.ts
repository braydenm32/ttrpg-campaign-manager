import { inApp } from './saveFile'

/** What vite.config.ts writes in as the app is built: the apps' version number, the day of the newest change in it, and that change's short name. */
declare const __BUILT__: { version: string; date: string; change: string }
const BUILT = typeof __BUILT__ === 'undefined' ? { version: '', date: '', change: '' } : __BUILT__

const day = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '')

/**
 * This copy of the app, in words for About and for a report: “30 December 2026 (4ee1cdf)”. The desktop
 * and phone apps have a number too (“1.0.37, 30 December 2026 (4ee1cdf)”); the website has none, since
 * it is always the newest.
 */
export function appVersion() {
  const date = day(BUILT.date)
  return [inApp() && BUILT.version, date && `${date}${BUILT.change ? ` (${BUILT.change})` : ''}`].filter(Boolean).join(', ') || 'a test copy'
}
