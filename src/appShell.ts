import { PUBLIC_APP_URL } from './cloud/client'
import { inApp } from './saveFile'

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
 * (plain .html files) open in the browser at wardedatlas.com, and a screen of the app (the table
 * screen) opens in the app's own window, where it has a way back (LeaveTableScreen in src/tvScreen.tsx,
 * the GM corner on the one with touch). Every other link inside the app is left alone.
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

let started = false

export function startAppShell() {
  if (started || !inApp()) return
  started = true
  // Before any handler of the app's own, so nothing else acts on a link that is leaving.
  document.addEventListener(
    'click',
    (ev) => {
      if (ev.defaultPrevented || ev.button !== 0) return
      const a = (ev.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      // A link in a text being edited is for putting the cursor in, as in a browser.
      if (!a || a.hasAttribute('download') || a.isContentEditable) return
      let url: URL
      try {
        url = new URL(a.href, location.href)
      } catch {
        return
      }
      // No tabs here: with "new tab" taken off it, the link opens in this window as any other does.
      if (a.target === '_blank' && ownScreen(url)) return a.removeAttribute('target')
      const page = sitePage(url)
      if (!page && !outside(url)) return
      ev.preventDefault()
      void openOutside(page ?? url.href).catch((err) => console.warn('Opening a link', err))
    },
    true,
  )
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
        location.hash = url.hash
        return null
      }
      if (url.protocol === 'blob:' || url.protocol === 'data:') return null
    } catch {
      // Not an address: left to the web view.
    }
    return open(target, name, features)
  }
}
