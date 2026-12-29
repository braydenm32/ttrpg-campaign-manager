import { useSyncExternalStore } from 'react'
import { db } from './db'
import { Ico } from './icons'
import { Sparkle } from '@phosphor-icons/react'
import { inApp } from './saveFile'
import { Help } from './help'

/**
 * Keeping the app safe on this device:
 *  - A new version of the web app waits until you choose to reload, instead of reloading by itself
 *    (which could cut off a recording or an edit in the middle of a session).
 *  - The browser is asked to keep this site's data, so it isn't cleared to save space (Safari, for
 *    one, clears sites you haven't opened for a week unless asked).
 *  - The desktop app has its pages built in, so it updates itself instead: it looks for a newer
 *    version on GitHub (the "Desktop and phone apps" workflow publishes them), fetches it quietly,
 *    and offers to restart into it. The phone apps come from Google Play and the App Store, which
 *    update them (and Apple allows no other way), so they don't look.
 */

let reload: (() => void) | undefined
/** A newer desktop app, fetched and waiting for a restart. */
let appUpdate: { version: string; run: () => Promise<void> } | undefined
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((l) => l())
const updateStore = {
  get: () => (reload ? 'web' : appUpdate ? appUpdate.version : ''),
  subscribe: (l: () => void) => {
    listeners.add(l)
    return () => listeners.delete(l)
  },
}

/** Registers the offline worker for the web version. The desktop app bundles its files, so it doesn't need this. */
export function startOffline() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || '__TAURI_INTERNALS__' in window) return
  import('virtual:pwa-register').then(({ registerSW }) => {
    const update = registerSW({
      immediate: true,
      onNeedRefresh: () => {
        reload = () => update(true)
        changed()
      },
      // A tab left open for days looks again now and then, and when it comes back to the front
      // (CODE-4): otherwise it only hears of a new version after a part of it has failed to open.
      onRegisteredSW: (_url, registration) => {
        if (!registration) return
        let looked = Date.now()
        const look = () => {
          if (!navigator.onLine || Date.now() - looked < LOOK_AGAIN_AFTER) return
          looked = Date.now()
          registration.update().catch(() => {})
        }
        setInterval(look, LOOK_AGAIN_AFTER)
        document.addEventListener('visibilitychange', () => !document.hidden && look())
      },
    })
  })
}

/** How long a browser tab waits before asking again whether there is a newer version. */
const LOOK_AGAIN_AFTER = 60 * 60_000

/** Waits for a new offline worker that is still being fetched to be ready (or to fail), but not for ever. */
const whenInstalled = (reg: ServiceWorkerRegistration, wait: number) =>
  new Promise<ServiceWorker | null>((done) => {
    const sw = reg.installing
    if (!sw) return done(reg.waiting)
    const timer = setTimeout(() => done(reg.waiting), wait)
    sw.addEventListener('statechange', () => {
      if (sw.state !== 'installed' && sw.state !== 'redundant' && sw.state !== 'activated') return
      clearTimeout(timer)
      done(reg.waiting)
    })
  })

/**
 * Reloads onto the newest version (CODE-4). A part of the app that is only fetched when first opened
 * (the map builder, say) fails in a tab from before an update: its file is gone from the server. A
 * plain reload then opens the OLD version again from the offline copy and fails again; only the new
 * version mends it. So the error screen's Reload comes here: the new version is asked for, told to
 * take over, and the page reloads onto it. With no offline worker (the apps, a first visit) or no
 * newer version, it is a plain reload.
 */
export async function reloadToNewest() {
  if (reload) return reload()
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    if (reg) {
      const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
      await Promise.race([reg.update().catch(() => {}), pause(8000)])
      const waiting = reg.waiting ?? (await whenInstalled(reg, 30_000))
      if (waiting) {
        const took = new Promise<void>((done) => navigator.serviceWorker.addEventListener('controllerchange', () => done(), { once: true }))
        waiting.postMessage({ type: 'SKIP_WAITING' })
        await Promise.race([took, pause(5000)])
      }
    }
  } catch (err) {
    console.warn('Looking for the newest version before reloading', err)
  }
  window.location.reload()
}

/** Whether an error is a part of the app that couldn't be fetched (not a fault in the page itself). */
export const partNotFetched = (error: { name?: string; message?: string }) =>
  /dynamically imported module|Importing a module script failed|module script|Unable to preload CSS|ChunkLoadError|Loading chunk/i.test(`${error.name} ${error.message}`)

/** How often an app left open looks again. */
const LOOK_EVERY = 6 * 60 * 60_000
/** A phone or tablet: its store updates the app. (An iPad says it is a Mac, but a Mac has no touch screen.) */
const onPhone = () => /android|iphone|ipad/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

/** The desktop app: a newer version is fetched in the background, then a restart puts it in. */
async function lookOnDesktop() {
  const { check } = await import('@tauri-apps/plugin-updater')
  const update = await check()
  if (!update || appUpdate?.version === update.version) return
  await update.download()
  appUpdate = {
    version: update.version,
    run: async () => {
      await update.install()
      const { relaunch } = await import('@tauri-apps/plugin-process')
      await relaunch()
    },
  }
  changed()
}

/** Starts looking for a newer desktop app (nothing in a browser, where the offline worker does it, nor on a phone, where the store does). */
export function startAppUpdates() {
  if (!inApp() || onPhone() || !import.meta.env.PROD) return
  const look = () => lookOnDesktop().catch((err) => console.warn('Looking for a newer version of the app', err))
  // Not straight away: opening the app comes first.
  setTimeout(look, 20_000)
  setInterval(look, LOOK_EVERY)
}

/** Asks the browser to keep this site's data, once there's something worth keeping. */
export async function keepData() {
  try {
    if (!navigator.storage?.persist || (await navigator.storage.persisted())) return
    if ((await db.worlds.count()) > 0) await navigator.storage.persist()
  } catch {
    // Not supported here: the backup reminder still helps.
  }
}

// The first world made on this device is the moment to ask.
db.worlds.hook('creating', () => void setTimeout(keepData, 500))

/** Whether the browser has promised to keep this site's data (undefined while checking or unknown). */
export async function dataIsKept(): Promise<boolean | undefined> {
  try {
    return navigator.storage?.persisted ? await navigator.storage.persisted() : undefined
  } catch {
    return undefined
  }
}

/** "A new version is ready": shown until you reload. */
export function UpdateBanner() {
  const ready = useSyncExternalStore(updateStore.subscribe, updateStore.get)
  if (!ready) return null
  if (ready !== 'web' && appUpdate)
    return (
      <div className="update-banner" role="status">
        <span>
          <Ico as={Sparkle} /> Version {appUpdate.version} of the Warded Atlas app is ready. <Help topic="appUpdates" />
        </span>
        <button className="small primary" onClick={() => void appUpdate?.run().catch((err) => console.warn('Updating the app', err))}>
          Restart now
        </button>
        <span className="muted small">or carry on: it asks again next time you open the app.</span>
      </div>
    )
  return (
    <div className="update-banner" role="status">
      <span><Ico as={Sparkle} /> A new version of the Warded Atlas is ready.</span>
      <button className="small primary" onClick={() => reload?.()}>
        Reload now
      </button>
      <span className="muted small">or carry on: it updates next time you open the app.</span>
    </div>
  )
}
