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
