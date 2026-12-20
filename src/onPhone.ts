/**
 * Words that differ between a computer and a phone. The page that lists every tool is the Toolbox
 * in a computer's sidebar and More on a phone's bar (PHONE_BAR in src/nav.ts), and Campaign, History
 * and Stories share one place on a phone's bar, Story (PHONE_JOINED), so a line that sends someone
 * there names the one this device has. A phone is tapped, not clicked (WORDS-1, WORDS-6). Read when
 * the line is drawn; no React, so a note (a toast) and a help tip can both ask.
 */

/** The app's phone layout: a window 800 px wide or less, the same line the styles draw. */
export const onPhone = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 800px)').matches

/** “Toolbox” on a computer, “More” on a phone. */
export const toolboxName = () => (onPhone() ? 'More' : 'Toolbox')

/** What a line written for a computer says on a phone instead. */
const ON_A_PHONE: [RegExp, string | ((m: string) => string)][] = [
  [/\bToolbox ›/g, 'More ›'],
  [/\b([Tt])he Tips switch in the top bar/g, (m) => m[0] + 'ips at the top of More'],
  [/\b(?:Campaign|History|Stories) ›/g, 'Story ›'],
  // The Lectern's quick note is a bar at the foot of a phone's screen.
  [/\bthe quick note at the top\b/g, 'the quick note at the foot'],
  [/\b([Cc])lick(s|ed|ing)?\b/g, (m) => (m[0] === 'C' ? 'T' : 't') + 'ap' + ({ s: 's', ed: 'ped', ing: 'ping' }[m.slice(5)] ?? '')],
]

/** A line written for a computer (“Toolbox › Files”, “History › Timeline”, “click”), in this device's words. */
export const forDevice = (text: string) => (onPhone() ? ON_A_PHONE.reduce((t, [find, put]) => (typeof put === 'string' ? t.replace(find, put) : t.replace(find, put)), text) : text)
