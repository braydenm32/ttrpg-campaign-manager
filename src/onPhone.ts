/**
 * Words that differ between a computer and a phone. The page that lists every tool is the Toolbox
 * in a computer's sidebar and More on a phone's bar (PHONE_BAR in src/nav.ts), so a line that sends
 * someone there names the one this device has. Read when the line is drawn; no React, so a note
 * (a toast) and a help tip can both ask.
 */

/** The app's phone layout: a window 800 px wide or less, the same line the styles draw. */
export const onPhone = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 800px)').matches

/** “Toolbox” on a computer, “More” on a phone. */
export const toolboxName = () => (onPhone() ? 'More' : 'Toolbox')

/** A line written for a computer (“Toolbox › Files”), in this device's words. */
export const forDevice = (text: string) => (onPhone() ? text.replace(/\bToolbox ›/g, 'More ›') : text)
