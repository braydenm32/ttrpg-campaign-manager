import { PUBLIC_APP_URL } from './cloud/client'
import { inApp } from './saveFile'
import { inDesktopApp, inTableWindow, TABLE_WINDOW } from './appKind'
import { nativeWakeLock } from './stayAwake'

/**
 * Links to other websites in the desktop and phone app.
 *
 * In a browser a link to another site opens in a new tab. The app is one window with the app in
 * it, and its web view either ignores such a link (a Mac does nothing at all with "open in a new
 * tab") or would load the other site in place of the app. So in the app, a link to another site,
 * or an email link, opens in the computer's or phone's own browser or mail program instead
 * (the opener plugin in src-tauri).
 *
 * The app's own pages that ask for a new tab are dead in it too (LAUNCH-3): nothing on a Mac or an
 * iPhone, a browser at an address only this app knows on Windows and Android. So the legal pages
 * (plain .html files) open in the browser at wardedatlas.com, and the table screen (with touch on or
 * not) opens in a second window of the desktop app's, beside the GM's own (openTableScreen). On a phone,
 * which has room for one window, and if that window can't be made, it opens in the app's window
 * instead, where it has a way back (LeaveTableScreen in src/tvScreen.tsx, the GM corner on the one
 * with touch). Any other screen of the app opens in this window.
 *
 * A middle click, or a click with Ctrl, Shift or Command held, asks a browser for a new tab or window.
 * Here it does what a plain click on the same link does: on another site's link the browser opens, and
 * on one of the app's own the click is made again without the key (so everything that listens for
 * a click, a question before leaving say, still hears it).
 */

/** Addresses that belong to another program: web pages elsewhere, email and phone links. */
const outside = (url: URL) => (url.protocol === 'http:' || url.protocol === 'https:' ? url.origin !== location.origin : url.protocol === 'mailto:' || url.protocol === 'tel:')

async function openOutside(href: string) {
  const { openUrl } = await import('@tauri-apps/plugin-opener')
  await openUrl(href)
}

/** Where one of the site's plain pages (privacy.html, terms.html…) is for a browser. Undefined for anything else. */
const sitePage = (url: URL) => (url.origin === location.origin && /\.html$/i.test(url.pathname) && !url.hash.startsWith('#/') ? new URL(url.pathname.replace(/^\/+/, '') + url.search + url.hash, PUBLIC_APP_URL).href : undefined)

/** A screen of the app itself ("#/screen/…"). */
const ownScreen = (url: URL) => url.origin === location.origin && url.hash.startsWith('#/')

/** The table screen, with touch on or not ("#/screen/<world>", "#/master/<world>"). */
const isTableScreen = (hash: string) => /^#\/(screen|master)\//.test(hash)

/** What the GM's window tells the table screen's own window when it is asked for again: which screen to show. */
const SHOW_SCREEN = 'table-screen'

/** Opens a screen of the app: the table screen in a window of its own on a computer, anything else in this one. */
async function openOwnScreen(hash: string) {
  const here = () => void (location.hash = hash)
  if (!isTableScreen(hash) || !inDesktopApp() || inTableWindow()) return here()
  try {
    const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow')
    const already = await WebviewWindow.getByLabel(TABLE_WINDOW)
    if (already) {
      const { emitTo } = await import('@tauri-apps/api/event')
      await emitTo(TABLE_WINDOW, SHOW_SCREEN, hash)
      await already.setFocus()
      return
    }
    await new Promise<void>((made, failed) => {
      // Only its size and name are said. Never `useHttpsScheme`, `incognito` or a data folder: with any
      // of them this window would have worlds of its own, and show nothing (scripts/app-identity.mjs).
      const w = new WebviewWindow(TABLE_WINDOW, {
        url: `index.html${hash}`,
        title: 'Table screen · The Warded Atlas',
        width: 1280,
        height: 760,
        minWidth: 480,
        minHeight: 320,
        backgroundColor: '#16141a',
      })
      void w.once('tauri://created', () => made())
      void w.once('tauri://error', (e) => failed(new Error(String(e.payload))))
    })
  } catch (err) {
    console.warn('The table screen’s own window didn’t open, so it opens in this one', err)
    here()
  }
}

/** In the table screen's own window: shows another world's table screen when the GM's window asks for it. */
async function listenForScreens() {
  const { listen } = await import('@tauri-apps/api/event')
  await listen<string>(SHOW_SCREEN, (e) => {
    if (typeof e.payload === 'string' && isTableScreen(e.payload)) location.hash = e.payload
  })
}

/** The link under a click, and where it goes. Nothing for one that saves a file, or in a text being edited (a click there puts the cursor in). */
function linkUnder(ev: MouseEvent) {
  const a = (ev.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
  if (!a || a.hasAttribute('download') || a.isContentEditable) return undefined
  try {
    return { a, url: new URL(a.href, location.href) }
  } catch {
    return undefined
  }
}

let started = false

export function startAppShell() {
  if (started || !inApp()) return
  started = true
  nativeWakeLock()
  if (inTableWindow()) void listenForScreens().catch((err) => console.warn('The table screen’s window', err))
  // Before any handler of the app's own, so nothing else acts on a link that is leaving.
  const onClick = (ev: MouseEvent) => {
    // The left button, or the middle one (a browser's way to ask for a tab).
    if (ev.defaultPrevented || ev.button > 1) return
    const link = linkUnder(ev)
    if (!link) return
    const { a, url } = link
    const page = sitePage(url)
    if (page || outside(url)) {
      ev.preventDefault()
      void openOutside(page ?? url.href).catch((err) => console.warn('Opening a link', err))
      return
    }
    if (!ownScreen(url)) return
    if (ev.button === 1 || ev.ctrlKey || ev.metaKey || ev.shiftKey) {
      // No tabs here: the same click again, plain.
      ev.preventDefault()
      ev.stopImmediatePropagation()
      a.click()
      return
    }
    if (isTableScreen(url.hash) && a.target === '_blank') {
      ev.preventDefault()
      void openOwnScreen(url.hash)
      return
    }
    // With "new tab" taken off it, the link opens in this window as any other does.
    if (a.target === '_blank') a.removeAttribute('target')
  }
  document.addEventListener('click', onClick, true)
  document.addEventListener('auxclick', onClick, true)
  // window.open with another site's address goes the same way. Anything else (a PDF from this
  // device, say) has no second window to go to in the app: the caller hears "nothing opened" and
  // says what to do instead.
  const open = window.open.bind(window)
  window.open = (target?: string | URL, name?: string, features?: string) => {
    if (target === undefined || target === '') return open(target, name, features)
    try {
      const url = new URL(String(target), location.href)
      const page = sitePage(url)
      if (page || outside(url)) {
        void openOutside(page ?? url.href).catch((err) => console.warn('Opening a link', err))
        return null
      }
      if (ownScreen(url)) {
        void openOwnScreen(url.hash)
        return null
      }
      if (url.protocol === 'blob:' || url.protocol === 'data:') return null
    } catch {
      // Not an address: left to the web view.
    }
    return open(target, name, features)
  }
}
