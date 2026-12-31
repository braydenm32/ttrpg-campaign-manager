import { inApp } from './saveFile'

/**
 * Which app this is: the desktop app, or a phone's or tablet's from its store. They differ in what
 * their web view can do: only a computer has room for a second window (the table screen's, see
 * src/appShell.ts), and only a computer can print (LAUNCH-7). A browser is neither, on any device.
 */

/** A phone or tablet. (An iPad says it is a Mac, but a Mac has no touch screen.) */
const phoneOrTablet = () => /android|iphone|ipad/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

/** The Android, iPhone or iPad app. */
export const inPhoneApp = () => inApp() && phoneOrTablet()

/** The iPhone or iPad app (not Android's, and not Safari on either). */
export const inAppleApp = () => inPhoneApp() && !/android/i.test(navigator.userAgent)

/**
 * Whether characters come in from D&D Beyond here: everywhere but in the iPhone and iPad app (the owner's
 * question 29, LAUNCH-13). They are read from an address the company doesn't publish for others, and
 * Apple can ask for proof of permission. The website reads them on the same phone.
 */
export const readsBeyond = () => !inAppleApp()

/** A line that lists where characters come from, without D&D Beyond where the app can't read it. */
export const importsNamed = (text: string) => (readsBeyond() ? text : text.replace(/D&D Beyond(, | or )/g, ''))

/** The Windows, Mac or Linux app. */
export const inDesktopApp = () => inApp() && !phoneOrTablet()

/** The name the desktop app knows the table screen's own window by (src-tauri/capabilities/table-window.json and lib.rs use it too). */
export const TABLE_WINDOW = 'table'

/** Whether this page is in that window. */
export const inTableWindow = () =>
  inApp() && (window as unknown as { __TAURI_INTERNALS__: { metadata?: { currentWindow?: { label?: string } } } }).__TAURI_INTERNALS__.metadata?.currentWindow?.label === TABLE_WINDOW

/** Closes the table screen's own window, from inside it. */
export async function closeTableWindow() {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  await getCurrentWindow().close()
}

/** Whether this device can print: a phone's or tablet's app has no printing at all, its browser does. */
export const canPrint = () => !inPhoneApp()

/** Said where Print would be, in an app that has none. */
export const PRINT_ELSEWHERE = 'This app can’t print. To print, open the world on a computer, or at wardedatlas.com in a browser: sync or a backup file takes it there.'

/** Where a link that asks for a tab opens. The apps have no tabs: another site opens in the browser. */
export const newTab = () => (inApp() ? 'your browser' : 'a new tab')

/** Where the table screen opens, for "Opens …". */
export const tableScreenOpens = () => (inPhoneApp() ? 'here in the app, filling this screen' : inApp() ? 'in a window of its own' : 'in a new tab')
