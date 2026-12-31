/**
 * Words that differ between a computer and a phone. The page that lists every tool is the Toolbox
 * in a computer's sidebar and More on a phone's bar (PHONE_BAR in src/nav.ts), and Campaign, History
 * and Stories share one place on a phone's bar, Story (PHONE_JOINED), so a line that sends someone
 * there names the one this device has. A phone is tapped, not clicked (WORDS-1, WORDS-6). Read when
 * the line is drawn; no React, so a note (a toast) and a help tip can both ask.
 */

import { importsNamed, readsBeyond } from './appKind'
import { inApp } from './saveFile'

/** The app's phone layout: a window 800 px wide or less, the same line the styles draw. */
export const onPhone = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 800px)').matches

/** Whether a finger does the pressing: a phone's layout, or a tablet (MAPSBUILD-15). A computer with a mouse and a touch screen still clicks. */
export const onTouch = () => onPhone() || (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches)

/** “Toolbox” on a computer, “More” on a phone. */
export const toolboxName = () => (onPhone() ? 'More' : 'Toolbox')

/** What a line written for a computer says on a phone instead: its own names for places. */
const ON_A_PHONE: [RegExp, string | ((m: string) => string)][] = [
  [/\bToolbox ›/g, 'More ›'],
  [/\b([Tt])he Tips switch in the top bar/g, (m) => m[0] + 'ips at the top of More'],
  [/\b(?:Campaign|History|Stories) ›/g, 'Story ›'],
  // The Lectern's quick note is a bar at the foot of a phone's screen.
  [/\bthe quick note at the top\b/g, 'the quick note at the foot'],
]
/** “Click” is “tap” on a phone and on a tablet, which keeps the computer's names for places. */
const tapped = (text: string) => text.replace(/\b([Cc])lick(s|ed|ing)?\b/g, (m) => (m[0] === 'C' ? 'T' : 't') + 'ap' + ({ s: 's', ed: 'ped', ing: 'ping' }[m.slice(5)] ?? ''))

/**
 * What a line written for the website says in the desktop and phone apps, which have no tabs: a link to
 * another site opens in the browser (src/appShell.ts), a PDF can only be saved, and worlds are kept in the app.
 */
const IN_AN_APP: [RegExp, string][] = [
  [/\bA PDF( \([^)]*\))? has Open, which reads it in your browser’s own PDF reader in a new tab, with search and zoom;/g, 'Download a PDF$1 to read it in this device’s own PDF reader;'],
  [/\bin (?:a new|another) tab\b/g, 'in your browser'],
  [/\bis kept in this browser on this device\b/g, 'is kept in this app on this device'],
  [/ A browser can clear a site’s data \([^)]*\), so keep a backup\./g, ' A lost or reset device takes them with it, so keep a backup.'],
]

/** A line written for a computer's browser (“Toolbox › Files”, “History › Timeline”, “click”, “in a new tab”), in this device's words. */
export function forDevice(text: string) {
  if (!readsBeyond() && text.startsWith('Bring a character in')) text = importsNamed(text)
  if (inApp()) text = IN_AN_APP.reduce((t, [find, put]) => t.replace(find, put), text)
  const placed = onPhone() ? ON_A_PHONE.reduce((t, [find, put]) => (typeof put === 'string' ? t.replace(find, put) : t.replace(find, put)), text) : text
  return onTouch() ? tapped(placed) : placed
}
